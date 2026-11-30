#pragma once

#include <atomic>
#include <cstdint>
#include <functional>
#include <string>
#include <vector>

#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <objbase.h>
#include "asiosys.h"
#include "asio.h"
#include "iasiodrv.h"
#endif

namespace saturn::asio {

enum class HostState {
  UNLOADED,
  LOADED,
  INITIALIZED,
  PREPARED,
  RUNNING
};

struct AsioDriverDescriptor {
  std::string id;
  std::string name;
  std::string clsid;
  std::string registryRoot; // HKLM\Software\ASIO or HKLM\Software\Wow6432Node\ASIO
};

struct AsioStreamMetrics {
  HostState state = HostState::UNLOADED;
  std::string driverName;
  long asioVersion = 2;
  long inputChannels = 0;
  long outputChannels = 0;
  long minBufferSize = 0;
  long maxBufferSize = 0;
  long preferredBufferSize = 0;
  long granularity = 0;
  long activeBufferSize = 0;
  long inputLatencySamples = 0;
  long outputLatencySamples = 0;
  long internalInputSamples = 0;
  long internalOutputSamples = 0;
  double sampleRate = 48000.0;
  bool timeInfoSupported = false;
  bool canReportOverload = false;
  bool supportsOutputReady = false;
  bool syncStabilized = false;
  uint64_t callbackCount = 0;
  uint64_t overloadCount = 0;
};

template <typename T, size_t Capacity>
class SpscRingBuffer {
 public:
  bool push(const T* data, size_t count) noexcept {
    const size_t w = write_.load(std::memory_order_relaxed);
    const size_t r = read_.load(std::memory_order_acquire);
    const size_t freeSpace = Capacity - 1 - ((w - r) & (Capacity - 1));
    if (count > freeSpace) return false;
    for (size_t i = 0; i < count; ++i) {
      buf_[(w + i) & (Capacity - 1)] = data[i];
    }
    write_.store((w + count) & (Capacity - 1), std::memory_order_release);
    return true;
  }

  size_t pop(T* out, size_t maxCount) noexcept {
    const size_t r = read_.load(std::memory_order_relaxed);
    const size_t w = write_.load(std::memory_order_acquire);
    const size_t available = (w - r) & (Capacity - 1);
    const size_t n = available < maxCount ? available : maxCount;
    for (size_t i = 0; i < n; ++i) {
      out[i] = buf_[(r + i) & (Capacity - 1)];
    }
    read_.store((r + n) & (Capacity - 1), std::memory_order_release);
    return n;
  }

  void clear() noexcept {
    read_.store(0, std::memory_order_release);
    write_.store(0, std::memory_order_release);
  }

 private:
  static_assert((Capacity & (Capacity - 1)) == 0, "Capacity must be a power of 2");
  T buf_[Capacity]{};
  std::atomic<size_t> read_{0};
  std::atomic<size_t> write_{0};
};

class SaturnAsioHostEngine {
 public:
  SaturnAsioHostEngine() = default;
  ~SaturnAsioHostEngine();

  SaturnAsioHostEngine(const SaturnAsioHostEngine&) = delete;
  SaturnAsioHostEngine& operator=(const SaturnAsioHostEngine&) = delete;

  // §IV.1 & §V.G: Enumerate Windows Registry COM ASIO drivers (64-bit & WOW6432Node)
  std::vector<AsioDriverDescriptor> enumerateDrivers() const;

  // §II.2 FSM: UNLOADED -> LOADED -> INITIALIZED -> PREPARED -> RUNNING
  bool loadAndInitialize(const std::string& driverNameOrClsid, void* hwnd = nullptr);
  bool prepareStream(double requestedSampleRate, long requestedBufferSize, long inputChCount = 2, long outputChCount = 2);
  bool start();
  void stop();
  void disposeAndUnload();
  void openControlPanel();

  // Must be polled on non-callback host thread to safely execute deferred kAsioResetRequest (§II.7 p.9)
  bool serviceDeferredRequests();

  AsioStreamMetrics getMetrics() const;
  SpscRingBuffer<float, 32768>& inputRing() { return inputRing_; }
  SpscRingBuffer<float, 32768>& outputRing() { return outputRing_; }

 private:
  AsioStreamMetrics metrics_{};
  SpscRingBuffer<float, 32768> inputRing_;
  SpscRingBuffer<float, 32768> outputRing_;
  std::atomic<bool> resetRequested_{false};
  std::atomic<bool> resyncRequested_{false};
  std::atomic<bool> latenciesChanged_{false};
  std::atomic<uint64_t> callbackCount_{0};
  std::atomic<uint64_t> overloadCount_{0};

#ifdef _WIN32
  IASIO* driver_ = nullptr;
  bool comInitialized_ = false;
  std::vector<ASIOBufferInfo> bufferInfos_;
  std::vector<ASIOChannelInfo> channelInfos_;
  ASIOCallbacks callbacks_{};

  static SaturnAsioHostEngine* activeInstance_;
  static void cbBufferSwitch(long doubleBufferIndex, ASIOBool directProcess);
  static ASIOTime* cbBufferSwitchTimeInfo(ASIOTime* params, long doubleBufferIndex, ASIOBool directProcess);
  static void cbSampleRateDidChange(ASIOSampleRate sRate);
  static long cbAsioMessage(long selector, long value, void* message, double* opt);

  void processBlock(long doubleBufferIndex, const ASIOTime* timeInfo);
#endif
};

} // namespace saturn::asio
