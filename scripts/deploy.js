const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const SmartVehicleKey = await hre.ethers.getContractFactory("SmartVehicleKey");
  const contract = await SmartVehicleKey.deploy();

  // ethers v5
  await contract.deployed();
  console.log("✅ SmartVehicleKey deployed to:", contract.address);

  // Register the demo NFC keys (same list as AUTHORIZED_UIDS in subscriber.js)
  await (await contract.authorizeKey("04:A1:B2:C3")).wait();
  await (await contract.authorizeKey("04:D4:E5:F6")).wait();
  console.log("🔑 Demo keys authorized");

  // Auto-write address into config/contractInfo.json
  const cfgDir = path.join(__dirname, "..", "config");
  const cfgPath = path.join(cfgDir, "contractInfo.json");
  fs.mkdirSync(cfgDir, { recursive: true });

  // Build the ABI path from the real artifact, so it is always correct
  const artifact = await hre.artifacts.readArtifact("SmartVehicleKey");

  const cfg = {
    address: contract.address,
    abiPath: `artifacts/${artifact.sourceName}/${artifact.contractName}.json`,
    networkUrl: "http://127.0.0.1:8545",
  };
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
  console.log("📝 Updated config/contractInfo.json");
}

main().catch((error) => {
  console.error("❌ Deploy failed:", error);
  process.exitCode = 1;
});