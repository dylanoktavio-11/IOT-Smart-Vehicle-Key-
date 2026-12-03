const { getSmartVehicleKeyContract } = require("../src/contractClient");

const STORE_FUNCTIONS = new Set(["storeAccessLog", "storeOdometer"]);

const { contract } = getSmartVehicleKeyContract();
const sigs = contract.interface.fragments
  .filter((f) => f.type === "function" && STORE_FUNCTIONS.has(f.name))
  .map((f) => f.format());

console.log("SmartVehicleKey store signatures:");
console.log(sigs.join("\n"));
