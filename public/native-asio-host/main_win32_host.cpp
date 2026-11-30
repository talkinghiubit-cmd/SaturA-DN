#include "asio_host_engine.hpp"

#include <chrono>
#include <iostream>
#include <thread>

int main(int argc, char** argv) {
  std::cout << "Saturn Pro Audio — Native Steinberg ASIO(R) 2.3.4 Windows Host\n";
  std::cout << "ASIO is a registered trademark of Steinberg Media Technologies GmbH.\n\n";

  saturn::asio::SaturnAsioHostEngine engine;
  const auto drivers = engine.enumerateDrivers();
  if (drivers.empty()) {
    std::cout << "No Steinberg ASIO COM drivers registered in HKLM\\Software\\ASIO.\n";
    return 1;
  }

  std::cout << "Discovered " << drivers.size() << " ASIO driver(s):\n";
  for (size_t i = 0; i < drivers.size(); ++i) {
    std::cout << "  [" << i << "] " << drivers[i].name
              << " (" << drivers[i].registryRoot << " | " << drivers[i].clsid << ")\n";
  }

  const std::string target = (argc > 1) ? argv[1] : drivers[0].name;
  if (!engine.loadAndInitialize(target)) {
    std::cerr << "Failed to initialize ASIO driver: " << target << "\n";
    return 2;
  }

  if (!engine.prepareStream(48000.0, 128, 2, 2)) {
    std::cerr << "Failed to create ASIO double buffers.\n";
    return 3;
  }

  if (!engine.start()) {
    std::cerr << "ASIOStart() failed.\n";
    return 4;
  }

  const auto m = engine.getMetrics();
  std::cout << "Streaming " << m.driverName << " @ " << m.sampleRate << " Hz, "
            << m.activeBufferSize << " smp (inLat=" << m.inputLatencySamples
            << ", outLat=" << m.outputLatencySamples << ")\n";

  float block[1024]{};
  for (int tick = 0; tick < 200; ++tick) {
    engine.serviceDeferredRequests();
    const size_t n = engine.inputRing().pop(block, static_cast<size_t>(m.activeBufferSize));
    if (n > 0) {
      engine.outputRing().push(block, n);
    }
    std::this_thread::sleep_for(std::chrono::milliseconds(5));
  }

  engine.disposeAndUnload();
  return 0;
}
