cmake_minimum_required(VERSION 3.20)
project(SaturnAsioHost LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Point ASIOSDK_DIR to your extracted Steinberg ASIO SDK 2.3.4 folder
set(ASIOSDK_DIR "${CMAKE_CURRENT_SOURCE_DIR}/ASIOSDK2.3" CACHE PATH "Path to Steinberg ASIO SDK 2.3")

add_executable(saturn-asio-host
  asio_host_engine.cpp
  main_win32_host.cpp
)

target_include_directories(saturn-asio-host PRIVATE
  "${CMAKE_CURRENT_SOURCE_DIR}"
  "${ASIOSDK_DIR}/common"
  "${ASIOSDK_DIR}/host"
  "${ASIOSDK_DIR}/host/pc"
)

if (WIN32)
  target_link_libraries(saturn-asio-host PRIVATE ole32 advapi32 winmm)
endif()
