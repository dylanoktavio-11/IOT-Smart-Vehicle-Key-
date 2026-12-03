const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const DEFAULT_HARDHAT_MNEMONIC =
  "test test test test test test test test test test test junk";
const DEFAULT_ABI_PATH = path.join(
  "artifacts",
  "contracts",
  "SmartVehicleKey.sol",
  "SmartVehicleKey.json"
);
const LEGACY_ABI_PATH = path.join(
  "artifacts",
  "contracts",
  "EnergyData.sol",
  "SmartVehicleKey.json"
);
const GENESIS_HASH = "0".repeat(64);

function loadContractInfo() {
  const infoPath = path.join(__dirname, "..", "config", "contractInfo.json");
  return JSON.parse(fs.readFileSync(infoPath, "utf8"));
}

function resolveArtifactPath(abiJsonPath) {
  const candidates = [abiJsonPath, DEFAULT_ABI_PATH, LEGACY_ABI_PATH]
    .filter(Boolean)
    .map((p) => (path.isAbsolute(p) ? p : path.join(__dirname, "..", p)));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }

  throw new Error(
    `Contract artifact not found at ${candidates[0]}. Run "npx hardhat compile" and "npx hardhat run scripts/deploy.js --network localhost" first.`
  );
}

function loadAbi(abiJsonPath = DEFAULT_ABI_PATH) {
  const p = resolveArtifactPath(abiJsonPath);
  const artifact = JSON.parse(fs.readFileSync(p, "utf8"));
  if (artifact.contractName && artifact.contractName !== "SmartVehicleKey") {
    throw new Error(
      `Expected SmartVehicleKey artifact, got "${artifact.contractName}" from ${abiJsonPath}. Re-run "npx hardhat run scripts/deploy.js --network localhost" to update config/contractInfo.json.`
    );
  }
  return artifact.abi;
}

function getSmartVehicleKeyContract(options = {}) {
  const info = loadContractInfo();
  const address = options.address || info.address;
  const abiPath = options.abiPath || info.abiPath || DEFAULT_ABI_PATH;
  const networkUrl = options.networkUrl || process.env.RPC_URL || info.networkUrl;

  const abi = loadAbi(abiPath);
  const provider = new ethers.providers.JsonRpcProvider(networkUrl);

  const privateKey = options.privateKey || process.env.PRIVATE_KEY;
  const wallet = privateKey
    ? new ethers.Wallet(privateKey, provider)
    : ethers.Wallet.fromMnemonic(
        options.mnemonic || DEFAULT_HARDHAT_MNEMONIC
      ).connect(provider);

  const contract = new ethers.Contract(address, abi, wallet);
  return { contract, provider, wallet };
}

function toOdometerMeters({ odometerMeters, odometerKm }) {
  if (odometerMeters !== undefined && odometerMeters !== null) {
    const meters = Number(odometerMeters);
    if (!Number.isInteger(meters) || meters < 0) {
      throw new Error(`Invalid odometerMeters: ${odometerMeters}`);
    }
    return meters;
  }
  if (odometerKm !== undefined && odometerKm !== null) {
    const km = Number(odometerKm);
    if (!Number.isFinite(km) || km < 0) {
      throw new Error(`Invalid odometerKm: ${odometerKm}`);
    }
    return Math.round(km * 1000);
  }
  throw new Error("Either odometerMeters or odometerKm is required");
}

function createSmartVehicleKeyClient(options = {}) {
  const { contract, provider, wallet } = getSmartVehicleKeyContract(options);

  return {
    contract,
    provider,
    wallet,

    async authorizeKey(uid) {
      const tx = await contract.authorizeKey(uid);
      return tx.wait();
    },

    async revokeKey(uid) {
      const tx = await contract.revokeKey(uid);
      return tx.wait();
    },

    async setWriter(writer, allowed) {
      const tx = await contract.setWriter(writer, allowed);
      return tx.wait();
    },

    async isKeyAuthorized(uid) {
      return contract.authorizedKeys(uid);
    },

    async storeAccessLog({ vin, uid, state, prevHash = GENESIS_HASH, logHash }) {
      const tx = await contract.storeAccessLog(vin, uid, state, prevHash, logHash);
      const receipt = await tx.wait();
      return { tx, receipt };
    },

    async storeOdometer({
      vin,
      odometerMeters,
      odometerKm,
      prevHash = GENESIS_HASH,
      odoHash,
    }) {
      const meters = toOdometerMeters({ odometerMeters, odometerKm });
      const tx = await contract.storeOdometer(vin, meters, prevHash, odoHash);
      const receipt = await tx.wait();
      return { tx, receipt, odometerMeters: meters };
    },

    async getAccessLogCount() {
      return (await contract.getAccessLogCount()).toNumber();
    },

    async getOdometerCount() {
      return (await contract.getOdometerCount()).toNumber();
    },

    async getLastOdometerMeters(vin) {
      return (await contract.lastOdometerMeters(vin)).toNumber();
    },

    async getLastAccessLogHash(vin) {
      const count = (await contract.getAccessLogCount()).toNumber();
      for (let i = count - 1; i >= 0; i--) {
        const log = await contract.accessLogs(i);
        if (!vin || log.vin === vin) return log.logHash;
      }
      return GENESIS_HASH;
    },

    async getLastOdometerHash(vin) {
      const count = (await contract.getOdometerCount()).toNumber();
      for (let i = count - 1; i >= 0; i--) {
        const rec = await contract.odometerRecords(i);
        if (!vin || rec.vin === vin) return rec.odoHash;
      }
      return GENESIS_HASH;
    },

    async isHashStored(hash) {
      return contract.isHashStored(hash);
    },

    async verifyAccessChain(vin) {
      const [valid, brokenAt] = await contract.verifyAccessChain(vin);
      return { valid, brokenAt: brokenAt.toNumber() };
    },

    async verifyOdometerChain(vin) {
      const [valid, brokenAt] = await contract.verifyOdometerChain(vin);
      return { valid, brokenAt: brokenAt.toNumber() };
    },
  };
}

module.exports = {
  GENESIS_HASH,
  loadContractInfo,
  loadAbi,
  getSmartVehicleKeyContract,
  createSmartVehicleKeyClient,
};
