// Copyright 2023, Dassault Systèmes SE
// All rights reserved.
//
// Redistribution and use permitted under the terms of the 3-clause BSD license.

#ifndef NUOJS_DATA_H
#define NUOJS_DATA_H

#include <array>
#include <atomic>
#include <chrono>
#include <cstddef>
#include <cstdint>
#include <new>
#include <ostream>
#include <stdexcept>
#include <string>
#include <string_view>
#include <sys/types.h>
#include <type_traits>
#include <utility>

#define NUOJS_DATA_NAMES_LIST(X)\
  X(NUOJS_DATA_NAMES_START)	\
  X(WAIT)			\
  X(QUE)			\
  X(DO)				\
  X(EXECUTE_CNT)		\
  X(EXECUTE_QUE)		\
  X(EXECUTE_DO)			\
  X(GETROWS_CNT)		\
  X(GETROWS_QUE)		\
  X(GETROWS_DO)			\
  X(RESULTSETCLOSE_CNT)		\
  X(RESULTSETCLOSE_QUE)		\
  X(RESULTSETCLOSE_DO)		\
  X(ROLLBACK_CNT)		\
  X(ROLLBACK_QUE)		\
  X(ROLLBACK_DO)		\
  X(COMMIT_CNT)			\
  X(COMMIT_QUE)			\
  X(COMMIT_DO)			\
  X(CONNECTIONCLOSE_CNT)	\
  X(CONNECTIONCLOSE_QUE)	\
  X(CONNECTIONCLOSE_DO)		\
  X(CONNECT_CNT)		\
  X(CONNECT_QUE)		\
  X(CONNECT_DO)			\
  X(NUOJS_DATA_NAMES_END)

enum class NuoJsDataNames : uint32_t {
#define X(name) name,
    NUOJS_DATA_NAMES_LIST(X)
#undef X
};

inline constexpr std::array<std::string_view, static_cast<size_t>(NuoJsDataNames::NUOJS_DATA_NAMES_END) + 1>
    NuoJsDataNamesStrings = {{
#define X(name) #name,
        NUOJS_DATA_NAMES_LIST(X)
#undef X
    }};

std::ostream& operator<<(std::ostream& os, NuoJsDataNames name);
std::string to_string(NuoJsDataNames name);

struct alignas(64) NuoJsDataCounter {
    static_assert(std::atomic<uint64_t>::is_always_lock_free, "Atomic uint64_t must be lock-free for shared memory!");
    static_assert(std::atomic<int64_t>::is_always_lock_free, "Atomic int64_t must be lock-free for shared memory!");

    std::atomic<uint64_t> current{0};
    std::atomic<uint64_t> high{0};
    std::atomic<int64_t> hightime{0};
    std::atomic<uint64_t> total{0};
};

static_assert(std::is_standard_layout_v<NuoJsDataCounter>, "NuoJsDataCounter must have standard layout!");
static_assert(sizeof(NuoJsDataCounter) == 64, "NuoJsDataCounter must be exactly one 64-byte cache line!");
static_assert(sizeof(NuoJsDataCounter) % alignof(NuoJsDataCounter) == 0, "NuoJsDataCounter size/alignment mismatch!");

struct alignas(64) NuoJsData {
    static_assert(std::atomic<int32_t>::is_always_lock_free, "Atomic int32_t must be lock-free for shared memory!");

    std::atomic<int32_t> pid{0};
    std::atomic<uint32_t> namelen{0};
    std::atomic<uint64_t> count{0};
    alignas(64) NuoJsDataCounter names[1];
    // Do not add any data members after the names array
};

static_assert(offsetof(NuoJsData, names) == 64, "names must start on Cache Line 1");
static_assert(alignof(NuoJsData) == 64, "NuoJsData must be 64-byte aligned");

class NuoJsDataManager {
public:
    static bool asyncCounters;
    static NuoJsDataManager& getInstance(bool create = false);

    // Read-only access safe for both creator and attached observer processes
    const NuoJsData* getReadOnlyData() const noexcept { return readOnlyPtr; }

    // Write access strictly available only to the creator process (nullptr for observers)
    NuoJsData* getMutableData() const noexcept { return mutablePtr; }

    bool isCreator() const noexcept { return isOwner; }
    static const char* get_shm_name();

    NuoJsDataManager(const NuoJsDataManager&) = delete;
    NuoJsDataManager& operator=(const NuoJsDataManager&) = delete;

private:
    inline static constexpr std::string_view Default_shm_name = "/nuodb:node";
    static std::string shm_name;

    NuoJsDataManager();
    ~NuoJsDataManager();

    static bool is_process_alive(pid_t pid);
    void initialize(bool create);

    NuoJsData* mutablePtr;
    const NuoJsData* readOnlyPtr;
    size_t mappedSize;
    bool isInitialized;
    bool isOwner;
    int shm_fd;
};

// Zero-overhead templated RAII guard
template <typename Func>
class Finally {
public:
    explicit Finally(Func&& cleanup) noexcept : cleanupFunc(std::move(cleanup)) {}
    ~Finally() { cleanupFunc(); }

    Finally(const Finally&) = delete;
    Finally& operator=(const Finally&) = delete;

private:
    Func cleanupFunc;
};

#ifdef NUOJS_DEBUG
#include <iostream>
#define NUOJS_DEBUG_LOG(msg) do { std::cout << msg << '\n'; } while (0)
#else
#define NUOJS_DEBUG_LOG(msg) do {} while (0)
#endif

inline int64_t nowNanos() {
    return std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::system_clock::now().time_since_epoch()) .count();
}

inline void updateHighWater(NuoJsDataCounter& c, uint64_t currentVal) {
    uint64_t prevHigh = c.high.load(std::memory_order_relaxed);
    while (currentVal > prevHigh && !c.high.compare_exchange_weak(prevHigh, currentVal, std::memory_order_relaxed)) {
    }
    if (currentVal > prevHigh) {
        c.hightime.store(nowNanos(), std::memory_order_relaxed);
    }
}

inline void countAdd(NuoJsData* arr, NuoJsDataNames idx, const char* label = "") {
    if (!NuoJsDataManager::asyncCounters || !arr) return;

    auto& c = arr->names[static_cast<uint32_t>(idx)];
    uint64_t cur = c.current.fetch_add(1, std::memory_order_relaxed) + 1;
    c.total.fetch_add(1, std::memory_order_relaxed);

    updateHighWater(c, cur);
    NUOJS_DEBUG_LOG(label);
}

inline void countSub(NuoJsData* arr, NuoJsDataNames idx, const char* label = "") {
    if (!NuoJsDataManager::asyncCounters || !arr) return;

    auto& c = arr->names[static_cast<uint32_t>(idx)];
    c.current.fetch_sub(1, std::memory_order_relaxed);

    NUOJS_DEBUG_LOG(label);
}

inline void waitRefresh(NuoJsData* arr) {
    if (!NuoJsDataManager::asyncCounters || !arr) return;

    auto& que  = arr->names[static_cast<uint32_t>(NuoJsDataNames::QUE)];
    auto& doC  = arr->names[static_cast<uint32_t>(NuoJsDataNames::DO)];
    auto& wait = arr->names[static_cast<uint32_t>(NuoJsDataNames::WAIT)];

    uint64_t q = que.current.load(std::memory_order_relaxed);
    uint64_t d = doC.current.load(std::memory_order_relaxed);
    uint64_t w = (q > d) ? (q - d) : 0;

    wait.current.store(w, std::memory_order_relaxed);
    updateHighWater(wait, w);
    NUOJS_DEBUG_LOG("WAIT");
}

#define NUOJS_CONCAT_IMPL(x, y) x##y
#define NUOJS_CONCAT(x, y) NUOJS_CONCAT_IMPL(x, y)

#define COUNT_ADD(arr, index) countAdd((arr), NuoJsDataNames::index, #index)
#define COUNT_SUB(arr, index) countSub((arr), NuoJsDataNames::index, #index)
#define WAIT_REFRESH(arr)     waitRefresh((arr))

#define ADD_COUNT(name, type, d) \
    do { \
        auto* nuojs_d_ = (d); \
        COUNT_ADD(nuojs_d_, name); \
        COUNT_ADD(nuojs_d_, type); \
        WAIT_REFRESH(nuojs_d_); \
    } while (0)

#define SUBTRACT_COUNT(name, type, d) \
    Finally NUOJS_CONCAT(nuojs_guard_, __LINE__)([nuojs_d_ = (d)]() { \
        COUNT_SUB(nuojs_d_, name); \
        COUNT_SUB(nuojs_d_, type); \
        WAIT_REFRESH(nuojs_d_); \
    })

#endif
