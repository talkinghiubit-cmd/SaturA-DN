# Saturn Pro Audio — Native Steinberg ASIO® 2.3.4 C++20 Windows Host

> **Trademark Attribution:** ASIO is a registered trademark of Steinberg Media Technologies GmbH.

Web browsers cannot load Windows `HKLM\Software\ASIO` COM `.dll` drivers directly inside the browser sandbox.
This directory contains Saturn Pro Audio's native Windows C++20 Steinberg ASIO® 2.3.4 Host implementation following the official Steinberg ASIO 2.3 Specification:

1. **Windows 64-bit & 32-bit COM Driver Discovery** (`HKLM\Software\ASIO` & `HKLM\Software\Wow6432Node\ASIO` via `CLSID` & `CoCreateInstance`).
2. **Strict ASIO Finite State Machine**: `UNLOADED -> LOADED -> INITIALIZED -> PREPARED -> RUNNING`.
3. **Post-Buffer Latency Inquiry**: Calls `ASIOGetLatencies()` strictly after `ASIOCreateBuffers()`.
4. **Full-Duplex Double-Buffered DMA Callbacks**: Uses `bufferSwitchTimeInfo()` with 3-callback sync warm-up, `ASIOOutputReady()`, lock-free SPSC ring buffers, and deferred `kAsioResetRequest` handling without mutating driver MMCSS `"Pro Audio"` thread priorities.

## Build on Windows (MSVC + Steinberg ASIO SDK 2.3.4)

```powershell
cmake -B build -DASIOSDK_DIR="C:\SDK\ASIOSDK2.3"
cmake --build build --config Release
.\build\Release\saturn-asio-host.exe
```
