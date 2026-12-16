#include <ncurses.h>
#include <vector>
#include <string>
#include <ctime>
#include <chrono>
#include <thread>
#include <algorithm>
#include <iomanip>
#include <sstream>
#include "NuoJsData.h"

using namespace std;

NuoJsDataManager& manager = NuoJsDataManager::getInstance(false);
const NuoJsData* infodata = manager.getReadOnlyData();

// Function to get current time string
string getFormattedTime() {
    auto now = chrono::system_clock::now();
    time_t time = chrono::system_clock::to_time_t(now);
    char buf[10];
    strftime(buf, sizeof(buf), "%H:%M:%S", localtime(&time));
    return string(buf);
}

std::string format_time_point(std::chrono::system_clock::time_point tp) {
    std::time_t t = std::chrono::system_clock::to_time_t(tp);
    // Use localtime() for local time zone, or gmtime() for UTC
    // Note: localtime() and gmtime() are not thread-safe; use localtime_s/localtime_r
    // or gmtime_s/gmtime_r for thread-safe alternatives where available.
    std::tm tm_struct = *std::localtime(&t);

    std::ostringstream oss;
    // Format the time as "YYYY-MM-DD HH:MM:SS"
    oss << std::put_time(&tm_struct, "%Y-%m-%d %H:%M:%S");
    return oss.str();
}

std::string formatNanoseconds(int64_t ns_count) {
    using namespace std::chrono;

    nanoseconds ns{ns_count};
    seconds sec = duration_cast<seconds>(ns);
    nanoseconds subsec = ns - sec;

    std::time_t tt = sec.count();
    std::tm tm_buf{};

    // Use thread-safe gmtime_r (POSIX) or gmtime_s (Windows) instead of std::gmtime
#if defined(_WIN32)
    gmtime_s(&tm_buf, &tt);
#else
    gmtime_r(&tt, &tm_buf); // Swap to localtime_r(&tt, &tm_buf) for local time
#endif

    std::ostringstream oss;
    oss << std::put_time(&tm_buf, "%Y-%m-%d %H:%M:%S")
        << '.' << std::setfill('0') << std::setw(9) << subsec.count();

    return oss.str();
}

std::string formatIso8601Utc(int64_t nanos) {
    // 1. Separate whole seconds from remaining nanoseconds
    std::time_t secs = static_cast<std::time_t>(nanos / 1'000'000'000LL);
    long rem_ns = static_cast<long>(nanos % 1'000'000'000LL);

    // Handle negative timestamps (dates before 1970-01-01) cleanly
    if (rem_ns < 0) {
        rem_ns += 1'000'000'000L;
        secs -= 1;
    }

    // 2. Convert whole seconds to a UTC calendar struct (thread-safe)
    std::tm utc_tm{};
#if defined(_WIN32)
    gmtime_s(&utc_tm, &secs);
#else
    gmtime_r(&secs, &utc_tm);
#endif

    // 3. Format the date and time with the 'T' separator
    char date_buf[32];
    std::strftime(date_buf, sizeof(date_buf), "%Y-%m-%dT%H:%M:%S", &utc_tm);

    // 4. Append 9-digit nanoseconds and the 'Z' (Zulu/UTC) designator
    char out_buf[64];
    std::snprintf(out_buf, sizeof(out_buf), "%s.%09ldZ", date_buf, rem_ns);

    return std::string(out_buf);
}


std::string formatUtcCxx17(int64_t nanos) {
    // 1. Split into whole seconds and sub-second nanoseconds
    std::time_t secs = static_cast<std::time_t>(nanos / 1'000'000'000LL);
    long rem_ns = static_cast<long>(nanos % 1'000'000'000LL);

    // Handle pre-1970 negative timestamps cleanly
    if (rem_ns < 0) {
        rem_ns += 1'000'000'000L;
        secs -= 1;
    }

    // 2. Convert seconds to UTC tm struct (thread-safe)
    std::tm utc_tm{};
#if defined(_WIN32)
    gmtime_s(&utc_tm, &secs);
#else
    gmtime_r(&secs, &utc_tm);
#endif

    // 3. Format date/time and append the 9-digit nanoseconds
    char date_buf[32];
    std::strftime(date_buf, sizeof(date_buf), "%Y-%m-%d %H:%M:%S", &utc_tm);

    char out_buf[64];
    std::snprintf(out_buf, sizeof(out_buf), "%s.%09ld UTC", date_buf, rem_ns);
    return std::string(out_buf);
}

std::string formatHostTimeWithOffset(int64_t nanos) {
    // 1. Separate whole seconds from remaining nanoseconds
    std::time_t secs = static_cast<std::time_t>(nanos / 1'000'000'000LL);
    long rem_ns = static_cast<long>(nanos % 1'000'000'000LL);

    if (rem_ns < 0) {
        rem_ns += 1'000'000'000L;
        secs -= 1;
    }

    // 2. Convert to the host machine's local timezone (thread-safe)
    std::tm local_tm{};
#if defined(_WIN32)
    localtime_s(&local_tm, &secs);
#else
    localtime_r(&secs, &local_tm);
#endif

    // 3. Format date/time and extract the numeric UTC offset (%z)
    char date_buf[32];
    char tz_buf[16];
    std::strftime(date_buf, sizeof(date_buf), "%Y-%m-%d %H:%M:%S", &local_tm);
    std::strftime(tz_buf, sizeof(tz_buf), "%z", &local_tm);

    // 4. Combine date/time, 9-digit nanoseconds, and UTC offset
    char out_buf[64];
    std::snprintf(out_buf, sizeof(out_buf), "%s.%09ld %s", date_buf, rem_ns, tz_buf);

    return std::string(out_buf);
}

std::string formatHostTime(int64_t nanos) {
    // 1. Separate whole seconds from remaining nanoseconds
    std::time_t secs = static_cast<std::time_t>(nanos / 1'000'000'000LL);
    long rem_ns = static_cast<long>(nanos % 1'000'000'000LL);

    if (rem_ns < 0) {
        rem_ns += 1'000'000'000L;
        secs -= 1;
    }

    // 2. Convert to the host machine's local timezone (thread-safe)
    std::tm local_tm{};
#if defined(_WIN32)
    localtime_s(&local_tm, &secs);
#else
    localtime_r(&secs, &local_tm);
#endif

    // 3. Format date/time and append 9-digit nanoseconds
    char date_buf[32];
    std::strftime(date_buf, sizeof(date_buf), "%Y-%m-%d %H:%M:%S", &local_tm);

    char out_buf[64];
    std::snprintf(out_buf, sizeof(out_buf), "%s.%09ld", date_buf, rem_ns);

    return std::string(out_buf);
}

std::string formatHostTimeSeconds(int64_t nanos) {
    // 1. Convert nanoseconds to whole seconds (adjusting negative pre-1970 values)
    std::time_t secs = static_cast<std::time_t>(nanos / 1'000'000'000LL);
    if ((nanos % 1'000'000'000LL) < 0) {
        secs -= 1;
    }

    // 2. Convert to the host machine's local timezone (thread-safe)
    std::tm local_tm{};
#if defined(_WIN32)
    localtime_s(&local_tm, &secs);
#else
    localtime_r(&secs, &local_tm);
#endif

    // 3. Format date and time without sub-seconds
    char date_buf[32];
    std::strftime(date_buf, sizeof(date_buf), "%Y-%m-%d %H:%M:%S", &local_tm);

    return std::string(date_buf);
}

int main() {
    // Initialize ncurses
    // Workaround drawing problem, call setlocale(LC_ALL, ""); before initscr() to enable Unicode, which allows ncurses to use proper line-drawing characters
    setlocale(LC_ALL, "");
    initscr();
    noecho();
    cbreak();
    curs_set(0); // Hide cursor
    timeout(1000); // Set wgetch timeout to 1s

    // Define windows
    int maxY, maxX;
    getmaxyx(stdscr, maxY, maxX);
    
    // Top Window (Graph): Height, Width, StartY, StartX
    WINDOW* graphWin = newwin(infodata->count.load(std::memory_order_relaxed)+4, maxX - 1, 1, 1);
    box(graphWin, 0, 0);
    mvwprintw(graphWin, 0, 2, " NuoDB Node.js Async Info ");

    // Bottom Window (Peaks): Height, Width, StartY, StartX
    WINDOW* peakWin = newwin(infodata->count.load(std::memory_order_relaxed)+2, (maxX - 1)/2, infodata->count.load(std::memory_order_relaxed)+5, 1);
    box(peakWin, 0, 0);
    mvwprintw(peakWin, 0, 2, " HighWater Tracker ");

    WINDOW* totalWin = newwin(infodata->count.load(std::memory_order_relaxed)+2, (maxX - 1)/2+1, infodata->count.load(std::memory_order_relaxed)+5, ((maxX - 1)/2)+1);
    box(totalWin, 0, 0);
    mvwprintw(totalWin, 0, 2, " Total Tracker ");


    while (getch() != 'q') {

        // --- Render Graph Window ---
        werase(graphWin);
        box(graphWin, 0, 0);
        mvwprintw(graphWin, 0, 2, " NuoDB Node.js Async Info ");
        
        int startX = infodata->namelen.load(std::memory_order_relaxed)+5;
        int barMaxLen = maxX - startX - 1;

        // Draw Tic Marks
        for (int i = 0; i <= (barMaxLen/10)-1; ++i) {
            int ticX = startX + (i * 10);
            mvwaddch(graphWin, infodata->count.load(std::memory_order_relaxed)+1, ticX, '+');
            mvwprintw(graphWin, infodata->count.load(std::memory_order_relaxed)+2, ticX - 1, "%d", i * 10);
        }

	// Draw Bars
        for (int i = 1; i < infodata->count.load(std::memory_order_relaxed); ++i) {
            const auto name = NuoJsDataNamesStrings.at(i);
            mvwprintw(graphWin, 1 + i, 2, "%-*.*s: ", static_cast<int>(infodata->namelen.load(std::memory_order_relaxed)), static_cast<int>(name.size()), name.data());
            
            // Draw # bar
            for (int j = 0; j < infodata->names[i].current.load(std::memory_order_relaxed); ++j) {
                mvwaddch(graphWin, 1 + i, startX + j, '#');
            }

            // High Water Mark |
            mvwaddch(graphWin, 1 + i, startX + infodata->names[i].high.load(std::memory_order_relaxed), ACS_VLINE);

            // Current Value
            mvwprintw(graphWin, 1 + i, infodata->namelen.load(std::memory_order_relaxed) + barMaxLen, "%d", infodata->names[i].current.load(std::memory_order_relaxed));
        }
        wrefresh(graphWin);

        // --- Render Peak Window ---
        werase(peakWin);
        box(peakWin, 0, 0);
        mvwprintw(peakWin, 0, 2, " HighWater Tracker (Current Time: %s) ", getFormattedTime().c_str());
        
        for (int i = 1; i < infodata->count.load(std::memory_order_relaxed); ++i) {
            const auto name = NuoJsDataNamesStrings.at(i);
            mvwprintw(peakWin, 1 + i, 2, "%.*s: %d at %s", 
	        static_cast<int>(name.size()), name.data(), infodata->names[i].high.load(std::memory_order_relaxed), formatHostTime(infodata->names[i].hightime.load(std::memory_order_relaxed)).c_str());
//              static_cast<int>(name.size()), name.data(), infodata->names[i].high.load(std::memory_order_relaxed), formatNanoseconds(infodata->names[i].hightime.load(std::memory_order_relaxed)).c_str());
//              static_cast<int>(name.size()), name.data(), infodata->names[i].high.load(std::memory_order_relaxed), formatIso8601Utc(infodata->names[i].hightime.load(std::memory_order_relaxed)).c_str());
//              static_cast<int>(name.size()), name.data(), infodata->names[i].high.load(std::memory_order_relaxed), formatUtcCxx17(infodata->names[i].hightime.load(std::memory_order_relaxed)).c_str());
//              static_cast<int>(name.size()), name.data(), infodata->names[i].high.load(std::memory_order_relaxed), formatHostTimeWithOffset(infodata->names[i].hightime.load(std::memory_order_relaxed)).c_str());
//              static_cast<int>(name.size()), name.data(), infodata->names[i].high.load(std::memory_order_relaxed), formatHostTimeSeconds(infodata->names[i].hightime.load(std::memory_order_relaxed)).c_str());
        }

        wrefresh(peakWin);
	
        // --- Render Total Window ---
        werase(totalWin);
        box(totalWin, 0, 0);
        mvwprintw(totalWin, 0, 2, " Total Tracker ");
        
        for (int i = 1; i < infodata->count.load(std::memory_order_relaxed); ++i) {
            const auto name = NuoJsDataNamesStrings.at(i);
            mvwprintw(totalWin, 1 + i, 2, "%.*s: %d", static_cast<int>(name.size()), name.data(), infodata->names[i].total.load(std::memory_order_relaxed));

        }
        wrefresh(totalWin);
    }

    // Clean up
    delwin(graphWin);
    delwin(peakWin);
    delwin(totalWin);
    endwin();
    return 0;
}
