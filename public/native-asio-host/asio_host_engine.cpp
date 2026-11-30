#include "asio_host_engine.hpp"

#include <algorithm>
#include <cmath>
#include <cstring>

namespace saturn::asio {

namespace {
#ifdef _WIN32
void decodeAsioChannelToFloat(const void* src, ASIOSampleType type, long frames, float* dst) noexcept {
  switch (type) {
    case ASIOSTInt16LSB: {
      const auto* p = static_cast<const int16_t*>(src);
      for (long i = 0; i < frames; ++i) dst[i] = static_cast<float>(p[i]) / 32768.0f;
      break;
    }
    case ASIOSTInt24LSB: {
      const auto* b = static_cast<const uint8_t*>(src);
      for (long i = 0; i < frames; ++i) {
        int32_t v = static_cast<int32_t>(b[i * 3]) |
                    (static_cast<int32_t>(b[i * 3 + 1]) << 8) |
                    (static_cast<int32_t>(b[i * 3 + 2]) << 16);
        if (v & 0x800000) v |= ~0xFFFFFF;
        dst[i] = static_cast<float>(v) / 8388608.0f;
      }
      break;
    }
    case ASIOSTInt32LSB: {
      const auto* p = static_cast<const int32_t*>(src);
      for (long i = 0; i < frames; ++i) dst[i] = static_cast<float>(static_cast<double>(p[i]) / 2147483648.0);
      break;
    }
    case ASIOSTInt32LSB24: {
      const auto* p = static_cast<const int32_t*>(src);
      for (long i = 0; i < frames; ++i) {
        int32_t v = p[i] & 0xFFFFFF;
        if (v & 0x800000) v |= ~0xFFFFFF;
        dst[i] = static_cast<float>(v) / 8388608.0f;
      }
      break;
    }
    case ASIOSTFloat64LSB: {
      const auto* p = static_cast<const double*>(src);
      for (long i = 0; i < frames; ++i) dst[i] = static_cast<float>(p[i]);
      break;
    }
    case ASIOSTFloat32LSB:
    default:
      std::memcpy(dst, src, static_cast<size_t>(frames) * sizeof(float));
      break;
  }
}

void encodeFloatToAsioChannel(const float* src, ASIOSampleType type, long frames, void* dst) noexcept {
  switch (type) {
    case ASIOSTInt16LSB: {
      auto* p = static_cast<int16_t*>(dst);
      for (long i = 0; i < frames; ++i) {
        const float s = std::clamp(src[i], -1.0f, 1.0f);
        p[i] = static_cast<int16_t>(s < 0.0f ? s * 32768.0f : s * 32767.0f);
      }
      break;
    }
    case ASIOSTInt24LSB: {
      auto* b = static_cast<uint8_t*>(dst);
      for (long i = 0; i < frames; ++i) {
        const float s = std::clamp(src[i], -1.0f, 1.0f);
        const int32_t v = std::clamp(static_cast<int32_t>(std::lrintf(s * 8388607.0f)), -8388608, 8388607);
        b[i * 3] = static_cast<uint8_t>(v & 0xFF);
        b[i * 3 + 1] = static_cast<uint8_t>((v >> 8) & 0xFF);
        b[i * 3 + 2] = static_cast<uint8_t>((v >> 16) & 0xFF);
      }
      break;
    }
    case ASIOSTInt32LSB: {
      auto* p = static_cast<int32_t*>(dst);
      for (long i = 0; i < frames; ++i) {
        const double s = std::clamp(static_cast<double>(src[i]), -1.0, 1.0);
        p[i] = static_cast<int32_t>(s < 0.0 ? s * 2147483648.0 : s * 2147483647.0);
      }
      break;
    }
    case ASIOSTFloat64LSB: {
      auto* p = static_cast<double*>(dst);
      for (long i = 0; i < frames; ++i) p[i] = static_cast<double>(src[i]);
      break;
    }
    case ASIOSTFloat32LSB:
    default:
      std::memcpy(dst, src, static_cast<size_t>(frames) * sizeof(float));
      break;
  }
}

void enumerateRegistryHive(HKEY root, const char* subkey, REGSAM samFlags, const char* rootLabel, std::vector<AsioDriverDescriptor>& out) {
  HKEY asioKey = nullptr;
  if (RegOpenKeyExA(root, subkey, 0, KEY_READ | samFlags, &asioKey) != ERROR_SUCCESS) {
    return;
  }
  char nameBuf[256]{};
  DWORD idx = 0;
  DWORD nameLen = sizeof(nameBuf);
  while (RegEnumKeyExA(asioKey, idx++, nameBuf, &nameLen, nullptr, nullptr, nullptr, nullptr) == ERROR_SUCCESS) {
    HKEY drvKey = nullptr;
    if (RegOpenKeyExA(asioKey, nameBuf, 0, KEY_READ | samFlags, &drvKey) == ERROR_SUCCESS) {
      char clsidBuf[128]{};
      char descBuf[256]{};
      DWORD clsidSize = sizeof(clsidBuf);
      DWORD descSize = sizeof(descBuf);
      if (RegQueryValueExA(drvKey, "CLSID", nullptr, nullptr, reinterpret_cast<LPBYTE>(clsidBuf), &clsidSize) == ERROR_SUCCESS) {
        RegQueryValueExA(drvKey, "Description", nullptr, nullptr, reinterpret_cast<LPBYTE>(descBuf), &descSize);
        AsioDriverDescriptor item;
        item.id = nameBuf;
        item.name = descBuf[0] != '\0' ? std::string(descBuf) : std::string(nameBuf);
        item.clsid = clsidBuf;
        item.registryRoot = rootLabel;
        out.push_back(std::move(item));
      }
      RegCloseKey(drvKey);
    }
    nameLen = sizeof(nameBuf);
  }
  RegCloseKey(asioKey);
}
#endif
} // namespace

#ifdef _WIN32
SaturnAsioHostEngine* SaturnAsioHostEngine::activeInstance_ = nullptr;
#endif

SaturnAsioHostEngine::~SaturnAsioHostEngine() {
  disposeAndUnload();
}

std::vector<AsioDriverDescriptor> SaturnAsioHostEngine::enumerateDrivers() const {
  std::vector<AsioDriverDescriptor> out;
#ifdef _WIN32
  enumerateRegistryHive(HKEY_LOCAL_MACHINE, "SOFTWARE\\ASIO", KEY_WOW64_64KEY, "HKLM\\Software\\ASIO", out);
  enumerateRegistryHive(HKEY_LOCAL_MACHINE, "SOFTWARE\\ASIO", KEY_WOW64_32KEY, "HKLM\\Software\\Wow6432Node\\ASIO", out);
#endif
  return out;
}

bool SaturnAsioHostEngine::loadAndInitialize(const std::string& driverNameOrClsid, void* hwnd) {
#ifdef _WIN32
  disposeAndUnload();

  if (SUCCEEDED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED))) {
    comInitialized_ = true;
  }

  std::string targetClsid = driverNameOrClsid;
  const auto drivers = enumerateDrivers();
  for (const auto& d : drivers) {
    if (d.id == driverNameOrClsid || d.name == driverNameOrClsid || d.clsid == driverNameOrClsid) {
      targetClsid = d.clsid;
      metrics_.driverName = d.name;
      break;
    }
  }

  wchar_t wideClsid[128]{};
  MultiByteToWideChar(CP_UTF8, 0, targetClsid.c_str(), -1, wideClsid, 128);
  CLSID clsid{};
  if (FAILED(CLSIDFromString(wideClsid, &clsid))) {
    return false;
  }

  // Steinberg ASIO COM in-process driver instantiation (§IV.1, §V.G)
  IASIO* drv = nullptr;
  if (FAILED(CoCreateInstance(clsid, nullptr, CLSCTX_INPROC_SERVER, clsid, reinterpret_cast<void**>(&drv))) || !drv) {
    return false;
  }
  driver_ = drv;
  activeInstance_ = this;
  metrics_.state = HostState::LOADED;

  if (driver_->init(hwnd) != ASIOTrue) {
    disposeAndUnload();
    return false;
  }

  char drvName[32]{};
  driver_->getDriverName(drvName);
  if (drvName[0] != '\0') metrics_.driverName = drvName;
  metrics_.asioVersion = 2;
  metrics_.state = HostState::INITIALIZED;

  // Query capabilities per §II.3
  driver_->getChannels(&metrics_.inputChannels, &metrics_.outputChannels);
  driver_->getBufferSize(&metrics_.minBufferSize, &metrics_.maxBufferSize, &metrics_.preferredBufferSize, &metrics_.granularity);
  driver_->getSampleRate(&metrics_.sampleRate);

  ASIOInternalBufferInfo internalInfo{};
  if (driver_->future(kAsioGetInternalBufferSamples, &internalInfo) == ASE_SUCCESS) {
    metrics_.internalInputSamples = internalInfo.inputSamples;
    metrics_.internalOutputSamples = internalInfo.outputSamples;
  }
  metrics_.canReportOverload = (driver_->future(kAsioCanReportOverload, nullptr) == ASE_SUCCESS);
  return true;
#else
  (void)driverNameOrClsid;
  (void)hwnd;
  return false;
#endif
}

bool SaturnAsioHostEngine::prepareStream(double requestedSampleRate, long requestedBufferSize, long inputChCount, long outputChCount) {
#ifdef _WIN32
  if (!driver_ || metrics_.state != HostState::INITIALIZED) return false;

  if (driver_->canSampleRate(requestedSampleRate) == ASE_OK) {
    driver_->setSampleRate(requestedSampleRate);
    driver_->getSampleRate(&metrics_.sampleRate);
  }

  long chosenBuf = requestedBufferSize > 0 ? requestedBufferSize : metrics_.preferredBufferSize;
  chosenBuf = std::clamp(chosenBuf, metrics_.minBufferSize, metrics_.maxBufferSize);
  metrics_.activeBufferSize = chosenBuf;

  const long inUse = std::min(inputChCount, metrics_.inputChannels);
  const long outUse = std::min(outputChCount, metrics_.outputChannels);
  const long totalCh = inUse + outUse;
  if (totalCh <= 0) return false;

  bufferInfos_.assign(static_cast<size_t>(totalCh), ASIOBufferInfo{});
  channelInfos_.assign(static_cast<size_t>(totalCh), ASIOChannelInfo{});

  long idx = 0;
  for (long i = 0; i < inUse; ++i, ++idx) {
    bufferInfos_[idx].isInput = ASIOTrue;
    bufferInfos_[idx].channelNum = i;
  }
  for (long o = 0; o < outUse; ++o, ++idx) {
    bufferInfos_[idx].isInput = ASIOFalse;
    bufferInfos_[idx].channelNum = o;
  }

  callbacks_.bufferSwitch = &SaturnAsioHostEngine::cbBufferSwitch;
  callbacks_.sampleRateDidChange = &SaturnAsioHostEngine::cbSampleRateDidChange;
  callbacks_.asioMessage = &SaturnAsioHostEngine::cbAsioMessage;
  callbacks_.bufferSwitchTimeInfo = &SaturnAsioHostEngine::cbBufferSwitchTimeInfo;

  if (driver_->createBuffers(bufferInfos_.data(), totalCh, chosenBuf, &callbacks_) != ASE_OK) {
    return false;
  }

  for (long c = 0; c < totalCh; ++c) {
    channelInfos_[c].channel = bufferInfos_[c].channelNum;
    channelInfos_[c].isInput = bufferInfos_[c].isInput;
    driver_->getChannelInfo(&channelInfos_[c]);
  }

  // §II.3 p. 6: ASIOGetLatencies() MUST be called AFTER ASIOCreateBuffers()
  driver_->getLatencies(&metrics_.inputLatencySamples, &metrics_.outputLatencySamples);
  metrics_.supportsOutputReady = (driver_->outputReady() == ASE_OK);
  metrics_.state = HostState::PREPARED;
  callbackCount_.store(0, std::memory_order_release);
  metrics_.syncStabilized = false;
  return true;
#else
  (void)requestedSampleRate;
  (void)requestedBufferSize;
  (void)inputChCount;
  (void)outputChCount;
  return false;
#endif
}

bool SaturnAsioHostEngine::start() {
#ifdef _WIN32
  if (!driver_ || metrics_.state != HostState::PREPARED) return false;
  inputRing_.clear();
  outputRing_.clear();
  callbackCount_.store(0, std::memory_order_release);
  if (driver_->start() != ASE_OK) {
    return false;
  }
  metrics_.state = HostState::RUNNING;
  return true;
#else
  return false;
#endif
}

void SaturnAsioHostEngine::stop() {
#ifdef _WIN32
  if (driver_ && metrics_.state == HostState::RUNNING) {
    driver_->stop();
    metrics_.state = HostState::PREPARED;
  }
#endif
}

void SaturnAsioHostEngine::disposeAndUnload() {
#ifdef _WIN32
  stop();
  if (driver_) {
    if (metrics_.state == HostState::PREPARED) {
      driver_->disposeBuffers();
    }
    driver_->Release();
    driver_ = nullptr;
  }
  activeInstance_ = nullptr;
  bufferInfos_.clear();
  channelInfos_.clear();
  metrics_ = AsioStreamMetrics{};
  if (comInitialized_) {
    CoUninitialize();
    comInitialized_ = false;
  }
#endif
}

void SaturnAsioHostEngine::openControlPanel() {
#ifdef _WIN32
  if (driver_) {
    driver_->controlPanel();
  }
#endif
}

bool SaturnAsioHostEngine::serviceDeferredRequests() {
#ifdef _WIN32
  if (latenciesChanged_.exchange(false) && driver_) {
    driver_->getLatencies(&metrics_.inputLatencySamples, &metrics_.outputLatencySamples);
  }
  if (resetRequested_.exchange(false)) {
    const std::string savedName = metrics_.driverName;
    const double savedRate = metrics_.sampleRate;
    const long savedBuf = metrics_.activeBufferSize;
    disposeAndUnload();
    if (loadAndInitialize(savedName) && prepareStream(savedRate, savedBuf)) {
      start();
    }
    return true;
  }
  return resyncRequested_.exchange(false);
#else
  return false;
#endif
}

AsioStreamMetrics SaturnAsioHostEngine::getMetrics() const {
  AsioStreamMetrics copy = metrics_;
  copy.callbackCount = callbackCount_.load(std::memory_order_acquire);
  copy.overloadCount = overloadCount_.load(std::memory_order_acquire);
  copy.syncStabilized = copy.callbackCount >= 3;
  return copy;
}

#ifdef _WIN32
void SaturnAsioHostEngine::cbBufferSwitch(long doubleBufferIndex, ASIOBool /*directProcess*/) {
  if (!activeInstance_) return;
  ASIOTime timeInfo{};
  activeInstance_->processBlock(doubleBufferIndex, &timeInfo);
}

ASIOTime* SaturnAsioHostEngine::cbBufferSwitchTimeInfo(ASIOTime* params, long doubleBufferIndex, ASIOBool /*directProcess*/) {
  if (activeInstance_) {
    activeInstance_->processBlock(doubleBufferIndex, params);
  }
  return params;
}

void SaturnAsioHostEngine::cbSampleRateDidChange(ASIOSampleRate sRate) {
  if (activeInstance_) {
    activeInstance_->metrics_.sampleRate = sRate;
  }
}

long SaturnAsioHostEngine::cbAsioMessage(long selector, long value, void* /*message*/, double* /*opt*/) {
  if (!activeInstance_) return 0L;
  switch (selector) {
    case kAsioSelectorSupported:
      switch (value) {
        case kAsioEngineVersion:
        case kAsioResetRequest:
        case kAsioBufferSizeChange:
        case kAsioResyncRequest:
        case kAsioLatenciesChanged:
        case kAsioSupportsTimeInfo:
        case kAsioOverload:
          return 1L;
        default:
          return 0L;
      }
    case kAsioEngineVersion:
      return 2L;
    case kAsioSupportsTimeInfo:
      activeInstance_->metrics_.timeInfoSupported = true;
      return 1L;
    case kAsioSupportsTimeCode:
      return 0L;
    case kAsioResetRequest:
    case kAsioBufferSizeChange:
      // §II.7 p. 9: Never unload driver directly inside asioMessage(); defer safely.
      activeInstance_->resetRequested_.store(true, std::memory_order_release);
      return 1L;
    case kAsioResyncRequest:
      activeInstance_->resyncRequested_.store(true, std::memory_order_release);
      return 1L;
    case kAsioLatenciesChanged:
      activeInstance_->latenciesChanged_.store(true, std::memory_order_release);
      return 1L;
    case kAsioOverload:
      activeInstance_->overloadCount_.fetch_add(1, std::memory_order_relaxed);
      return 1L;
    default:
      return 0L;
  }
}

void SaturnAsioHostEngine::processBlock(long doubleBufferIndex, const ASIOTime* /*timeInfo*/) {
  // Note: Do NOT alter driver thread priority here (MMCSS Pro Audio CRITICAL belongs to driver per §V.D).
  const uint64_t cb = callbackCount_.fetch_add(1, std::memory_order_relaxed) + 1;
  (void)cb;

  const long frames = metrics_.activeBufferSize;
  float tempBuf[4096]{};
  const long safeFrames = std::min(frames, 4096L);

  for (size_t i = 0; i < bufferInfos_.size(); ++i) {
    const auto& info = bufferInfos_[i];
    const auto& chInfo = channelInfos_[i];
    void* bufPtr = info.buffers[doubleBufferIndex];
    if (!bufPtr) continue;

    if (info.isInput == ASIOTrue && info.channelNum == 0) {
      decodeAsioChannelToFloat(bufPtr, chInfo.type, safeFrames, tempBuf);
      inputRing_.push(tempBuf, static_cast<size_t>(safeFrames));
    } else if (info.isInput == ASIOFalse) {
      if (outputRing_.pop(tempBuf, static_cast<size_t>(safeFrames)) == static_cast<size_t>(safeFrames)) {
        encodeFloatToAsioChannel(tempBuf, chInfo.type, safeFrames, bufPtr);
      } else {
        std::memset(bufPtr, 0, static_cast<size_t>(safeFrames) * sizeof(float));
      }
    }
  }

  if (metrics_.supportsOutputReady && driver_) {
    driver_->outputReady();
  }
}
#endif

} // namespace saturn::asio
