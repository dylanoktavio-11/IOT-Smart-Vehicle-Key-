const { getSmartVehicleKeyContract } = require("../src/contractClient");

async function main() {
  const { provider, contract, wallet } = getSmartVehicleKeyContract();

  console.log("RPC        :", provider.connection.url);
  console.log("Contract   :", contract.address);

  // 1. Is the chain reachable?
  try {
    console.log("Block      :", await provider.getBlockNumber());
  } catch (e) {
    console.log('❌ Cannot reach the RPC. Is "npx hardhat node" running?');
    process.exitCode = 1;
    return;
  }

  // 2. Is there bytecode at the configured address?
  const code = await provider.getCode(contract.address);
  console.log("Code length:", code.length, `(${(code.length - 2) / 2} bytes)`);

  if (code === "0x") {
    console.log("❌ No contract at this address");
    console.log("   The local chain was probably restarted. Redeploy with:");
    console.log("   npx hardhat run scripts/deploy.js --network localhost");
    process.exitCode = 1;
    return;
  }
  console.log("✅ Contract bytecode exists");

  // 3. Does the deployed code really behave like SmartVehicleKey (ABI matches)?
  try {
    const owner = await contract.owner();
    const logs = (await contract.getAccessLogCount()).toNumber();
    const odo = (await contract.getOdometerCount()).toNumber();
    const isWriter = await contract.writers(wallet.address);

    console.log("✅ ABI matches SmartVehicleKey");
    console.log("Owner (TA) :", owner);
    console.log("Wallet     :", wallet.address, isWriter ? "(writer)" : "(NOT a writer)");
    console.log("Access logs:", logs, "| Odometer records:", odo);
  } catch (e) {
    console.log("⚠️ Bytecode exists, but SmartVehicleKey functions failed.");
    console.log("   The address may hold an older contract. Redeploy with:");
    console.log("   npx hardhat run scripts/deploy.js --network localhost");
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error("❌ check failed:", e.message);
  process.exitCode = 1;
});