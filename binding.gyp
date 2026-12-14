{
  "target_defaults": {
    "sources": [
      "src/NuoJsAddon.cpp",
      "src/NuoJsConnection.cpp",
      "src/NuoJsDriver.cpp",
      "src/NuoJsErrMsg.cpp",
      "src/NuoJsJson.cpp",
      "src/NuoJsNan.cpp",
      "src/NuoJsNanDate.cpp",
      "src/NuoJsOptions.cpp",
      "src/NuoJsParams.cpp",
      "src/NuoJsResultSet.cpp",
      "src/NuoJsTypes.cpp",
      "src/NuoJsValue.cpp",
      "src/NuoJsData.cpp"
    ]
  },
  "targets": [
    {
      "target_name": "nuodb",
      "configurations": {
        "Release": {
          "defines": [ "NDEBUG" ],
          "cflags_cc": [ "-O3", "-Wall" ],
          "cflags!": [
            "-fno-exceptions"
          ],
          "cflags_cc!": [
            "-fno-exceptions",
            "-Wno-overloaded-virtual"
          ],
          "msvs_settings": {
            "VCCLCompilerTool": {
              "Optimization": 3,
              "RuntimeLibrary": 0
            }
          },
          "xcode_settings": {
            "GCC_ENABLE_CPP_EXCEPTIONS": "YES",
            "CLANG_CXX_LIBRARY": "libc++",
            "MACOSX_DEPLOYMENT_TARGET": "10.7"
          },
          "cflags": [
            "-g",
            "-Wall",
            "-Werror",
            "-Wextra",
            "-Wno-cast-function-type"
          ],
          "cflags_cc": [
            "-g",
            "-Wall",
            "-Werror",
            "-Wextra",
            "-std=c++20"
          ],
        },
        "Debug": {
          "defines": [ "DEBUG", "_DEBUG" ],
          "cflags_cc": [ "-g", "-O0", "-Wall" ],
          "cflags!": [
            "-fno-exceptions"
          ],
          "cflags_cc!": [
            "-fno-exceptions",
            "-Wno-overloaded-virtual"
          ],
          "xcode_settings": {
            "GCC_ENABLE_CPP_EXCEPTIONS": "YES",
            "CLANG_CXX_LIBRARY": "libc++",
            "MACOSX_DEPLOYMENT_TARGET": "10.7"
          },
          "msvs_settings": {
            "VCCLCompilerTool": {
              "Optimization": 0,
              "RuntimeLibrary": 1
            }
          },
          "cflags": [
            "-g",
            "-Wall",
            "-Werror",
            "-Wextra",
            "-Wno-cast-function-type"
          ],
          "cflags_cc": [
            "-g",
            "-Wall",
            "-Werror",
            "-Wextra",
            "-std=c++20"
          ],
        },
      },
      "variables": {
         "nuodb_client_package": "<!(node -p \"(process.env.NUODB_CLIENT_PACKAGE || process.env.NUODB_HOME || (process.cwd() + '/.nuodb_client_tmp')).replace(/[\\\\/]+$/, '')\")",
          },
      "include_dirs": [
        "src",
        "<(nuodb_client_package)/include/",
        "<!(node -e \"require('nan')\")"
      ],
      "libraries": [
        "-g",
        "-ldl",
        "-lpthread",
        "-Wl,-rpath,<(nuodb_client_package)/lib64",
        "-L<(nuodb_client_package)/lib64",
        "-lNuoRemote",
        "-lrt"
      ]
    }
  ]
}
