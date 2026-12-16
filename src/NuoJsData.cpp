// Copyright 2023, Dassault Systèmes SE
// All rights reserved.
//
// Redistribution and use permitted under the terms of the 3-clause BSD license.

#include "NuoJsData.h"

#include <algorithm>
#include <cerrno>
#include <cstdlib>
#include <cstring>
#include <fcntl.h>
#include <limits.h>
#include <mutex>
#include <signal.h>
#include <strings.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <system_error>
#include <unistd.h>

bool NuoJsDataManager::asyncCounters = true;
std::string NuoJsDataManager::shm_name = "";

std::ostream& operator<<(std::ostream& os, NuoJsDataNames name) {
    os << NuoJsDataNamesStrings.at(static_cast<uint32_t>(name));
    return os;
}

std::string to_string(NuoJsDataNames f) {
    return std::string(NuoJsDataNamesStrings.at(static_cast<uint32_t>(f)));
}

NuoJsDataManager& NuoJsDataManager::getInstance(bool create) {
    static NuoJsDataManager instance;
    static std::once_flag initFlag;
    std::call_once(initFlag, [&]() {
        instance.initialize(create);
    });
    return instance;
}

NuoJsDataManager::NuoJsDataManager()
    : mutablePtr(nullptr),
      readOnlyPtr(nullptr),
      mappedSize(0),
      isInitialized(false),
      isOwner(false),
      shm_fd(-1) {}

NuoJsDataManager::~NuoJsDataManager() {
    if (readOnlyPtr != nullptr && mappedSize > 0) {
        munmap(const_cast<NuoJsData*>(readOnlyPtr), mappedSize);
        readOnlyPtr = nullptr;
        mutablePtr = nullptr;
    }
    if (shm_fd != -1) {
        close(shm_fd);
        shm_fd = -1;
    }
    if (isOwner) {
        shm_unlink(NuoJsDataManager::get_shm_name());
    }
}

const char* NuoJsDataManager::get_shm_name() {
    if (NuoJsDataManager::shm_name.empty()) {
        std::string name(NuoJsDataManager::Default_shm_name);
        name += ":";

        if (const char* env_var_value = std::getenv("NUODB_NODE_NAME"); env_var_value != nullptr) {
            name += env_var_value;
        } else {
            char hostname[HOST_NAME_MAX + 1]{};
            if (gethostname(hostname, sizeof(hostname)) != 0) {
                throw std::system_error(errno, std::generic_category(), "gethostname failed");
            }
            hostname[sizeof(hostname) - 1] = '\0';
            name += hostname;
        }
        NuoJsDataManager::shm_name = std::move(name);
    }
    return NuoJsDataManager::shm_name.c_str();
}

bool NuoJsDataManager::is_process_alive(pid_t pid) {
    if (pid <= 0) return false;
    if (kill(pid, 0) == 0) return true;
    return errno == EPERM;
}

void NuoJsDataManager::initialize(bool create) {
    NuoJsDataManager::asyncCounters = true;
    if (const char* env_val = std::getenv("NUODB_ASYNC_COUNTERS"); env_val != nullptr) {
        if (strcasecmp(env_val, "false") == 0 || std::strcmp(env_val, "0") == 0) {
            NuoJsDataManager::asyncCounters = false;
        }
    }

    const uint32_t startIdx = static_cast<uint32_t>(NuoJsDataNames::NUOJS_DATA_NAMES_START);
    const uint32_t endIdx   = static_cast<uint32_t>(NuoJsDataNames::NUOJS_DATA_NAMES_END);
    const uint32_t namesCount = (endIdx > startIdx) ? (endIdx - startIdx) : 0;

    const size_t extraElements = (namesCount > 0) ? (namesCount - 1) : 0;
    const size_t shm_size = sizeof(NuoJsData) + extraElements * sizeof(NuoJsDataCounter);
    const char* name = NuoJsDataManager::get_shm_name();

    if (create) {
        shm_fd = shm_open(name, O_CREAT | O_EXCL | O_RDWR, 0666);

        if (shm_fd == -1 && errno == EEXIST) {
            int existing_fd = shm_open(name, O_RDONLY, 0);
            if (existing_fd != -1) {
                struct stat st{};
                if (fstat(existing_fd, &st) == 0 && st.st_size >= static_cast<off_t>(sizeof(NuoJsData))) {
                    void* ptr = mmap(nullptr, static_cast<size_t>(st.st_size), PROT_READ, MAP_SHARED, existing_fd, 0);
                    if (ptr != MAP_FAILED) {
                        const auto* existing_header = std::launder(reinterpret_cast<const NuoJsData*>(ptr));
                        pid_t owner_pid = static_cast<pid_t>(existing_header->pid.load(std::memory_order_acquire));
                        munmap(ptr, static_cast<size_t>(st.st_size));

                        if (is_process_alive(owner_pid)) {
                            close(existing_fd);
                            throw std::runtime_error("Shared memory is actively owned by PID " + std::to_string(owner_pid));
                        }
                    }
                }
                close(existing_fd);
            }

            if (shm_unlink(name) == -1 && errno != ENOENT) {
                throw std::system_error(errno, std::generic_category(), "shm_unlink failed");
            }

            shm_fd = shm_open(name, O_CREAT | O_EXCL | O_RDWR, 0666);
        }

        if (shm_fd == -1) {
            throw std::system_error(errno, std::generic_category(), "shm_open (create) failed");
        }

        try {
            if (ftruncate(shm_fd, static_cast<off_t>(shm_size)) == -1) {
                throw std::system_error(errno, std::generic_category(), "ftruncate failed");
            }

            void* rawPtr = mmap(nullptr, shm_size, PROT_READ | PROT_WRITE, MAP_SHARED, shm_fd, 0);
            if (rawPtr == MAP_FAILED) {
                throw std::system_error(errno, std::generic_category(), "mmap failed");
            }

            if (reinterpret_cast<uintptr_t>(rawPtr) % alignof(NuoJsData) != 0) {
                munmap(rawPtr, shm_size);
                throw std::runtime_error("mmap returned unaligned pointer for NuoJsData");
            }

            close(shm_fd);
            shm_fd = -1;

	    if (rawPtr == nullptr) {
                throw std::runtime_error("Cannot construct NuoJsData in null shared memory pointer");
            }

            NuoJsData* header = new (rawPtr) NuoJsData();
            if (header == nullptr) {
                throw std::runtime_error("Placement new returned nullptr for NuoJsData");
            }

            mutablePtr = header;
            readOnlyPtr = header;
            mappedSize = shm_size;
            isOwner = true;

            const int64_t now_ns = nowNanos();
            for (size_t i = 0; i < namesCount; ++i) {
                if (i > 0) {
                    new (&header->names[i]) NuoJsDataCounter();
                }
                header->names[i].hightime.store(now_ns, std::memory_order_relaxed);
            }

            uint32_t maxNameLen = 0;
            if (NuoJsDataNamesStrings.size() > 2) {
                for (std::size_t i = 1; i <= NuoJsDataNamesStrings.size() - 2; ++i) {
                    maxNameLen = std::max(maxNameLen, static_cast<uint32_t>(NuoJsDataNamesStrings[i].length()));
                }
            }

            header->namelen.store(maxNameLen, std::memory_order_relaxed);
            header->count.store(namesCount, std::memory_order_relaxed);
            header->pid.store(static_cast<int32_t>(getpid()), std::memory_order_release);

            isInitialized = true;
        } catch (...) {
            if (shm_fd != -1) {
                close(shm_fd);
                shm_fd = -1;
            }
            if (readOnlyPtr != nullptr) {
                munmap(const_cast<NuoJsData*>(readOnlyPtr), mappedSize);
                readOnlyPtr = nullptr;
                mutablePtr = nullptr;
            }
            shm_unlink(name);
            throw;
        }
    } else {
        shm_fd = shm_open(name, O_RDONLY, 0);
        if (shm_fd == -1) {
            throw std::system_error(errno, std::generic_category(),
                                    std::string("shm_open (attach) failed for ") + name);
        }

        try {
            struct stat st{};
            if (fstat(shm_fd, &st) == -1) {
                throw std::system_error(errno, std::generic_category(), "fstat failed");
            }
            if (st.st_size < static_cast<off_t>(shm_size)) {
                throw std::runtime_error("Shared memory segment is smaller than expected");
            }

            void* rawPtr = mmap(nullptr, shm_size, PROT_READ, MAP_SHARED, shm_fd, 0);
            if (rawPtr == MAP_FAILED) {
                throw std::system_error(errno, std::generic_category(), "mmap failed");
            }

            if (reinterpret_cast<uintptr_t>(rawPtr) % alignof(NuoJsData) != 0) {
                munmap(rawPtr, shm_size);
                throw std::runtime_error("mmap returned unaligned pointer for NuoJsData");
            }

            close(shm_fd);
            shm_fd = -1;

            const NuoJsData* header = std::launder(reinterpret_cast<const NuoJsData*>(rawPtr));

            if (header->pid.load(std::memory_order_acquire) == 0) {
                munmap(rawPtr, shm_size);
                throw std::runtime_error("Shared memory segment is not yet initialized by creator");
            }

	    if (header == nullptr) {
                throw std::runtime_error("Header for Read Only Shared Memory is unexpectantly null");
            }

            mutablePtr = nullptr;
            readOnlyPtr = header;
            mappedSize = shm_size;
            isOwner = false;
            isInitialized = true;
        } catch (...) {
            if (shm_fd != -1) {
                close(shm_fd);
                shm_fd = -1;
            }
            throw;
        }
    }
}
