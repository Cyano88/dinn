/** Omit this setting for a public drop. An explicitly empty cohort admits nobody. */
export function santaPilotOwners(env=process.env){
 const value=env.DINN_SANTA_PILOT_OWNERS;
 return value===undefined?null:value.split(',').map(id=>id.trim()).filter(Boolean);
}
