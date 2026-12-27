import manifest from "../../package.json" with { type: "json" };

/** How the app names itself to the programs it starts. */
export const CLIENT_INFO = { name: "vibecode", version: manifest.version };
