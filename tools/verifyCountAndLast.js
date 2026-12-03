const { getSmartVehicleKeyContract } = require("../src/contractClient");

async function main() {
  const { contract, provider } = getSmartVehicleKeyContract();

  const net = await provider.getNetwork();
  console.log("🌐 chainId:", net.chainId);
  console.log("✅ Contract:", contract.address);

  const code = await provider.getCode(contract.address);
  console.log("📦 Code length:", code.length);
  if (code === "0x") {
    console.log("⚠️ No contract deployed at this address on the current RPC.");
    return;
  }

  const block = await provider.getBlockNumber();
  console.log("🧱 Block:", block);

  // ---------- 1. Access logs ----------
  const accessCount = (await contract.getAccessLogCount()).toNumber();
  console.log("📊 getAccessLogCount():", accessCount);

  if (accessCount === 0) {
    console.log("ℹ️ No access log records yet.");
  } else {
    const lastAccess = accessCount - 1;
    const log = await contract.accessLogs(lastAccess);
    console.log(`📦 accessLogs(${lastAccess}):`, {
      vin: log.vin,
      uid: log.uid,
      state: log.state,
      granted: log.granted,
      prevHash: log.prevHash,
      logHash: log.logHash,
      blockTime: log.blockTime.toString(),
    });
  }

  // ---------- 2. Odometer records ----------
  const odoCount = (await contract.getOdometerCount()).toNumber();
  console.log("📊 getOdometerCount():", odoCount);

  if (odoCount === 0) {
    console.log("ℹ️ No odometer records yet.");
  } else {
    const lastOdo = odoCount - 1;
    const rec = await contract.odometerRecords(lastOdo);
    console.log(`📦 odometerRecords(${lastOdo}):`, {
      vin: rec.vin,
      odometerMeters: rec.odometerMeters.toString(),
      odometerKm: rec.odometerMeters.toNumber() / 1000,
      prevHash: rec.prevHash,
      odoHash: rec.odoHash,
      blockTime: rec.blockTime.toString(),
    });
  }
}

main().catch((e) => {
  console.error("❌ Error:", e.message || e);
  process.exit(1);
});
