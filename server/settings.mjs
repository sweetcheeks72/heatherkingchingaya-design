// Reads one of the project's settings. Vercel cannot rename a saved secret, so a name typed in small letters counts too.
export const setting = (name) => process.env[name]?.trim() || process.env[name.toLowerCase()]?.trim();
