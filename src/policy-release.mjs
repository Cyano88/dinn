import {createHash} from 'node:crypto';
export function policyLinks(env){
 function url(value){
  if(!value)return null;
  try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null;}catch{return null;}
 }
 const terms=url(env.DINN_TERMS_URL),privacy=url(env.DINN_PRIVACY_URL);
 return terms&&privacy?{terms,privacy}:null;
}
export function publishedPolicies(env){
 const version=env.DINN_POLICY_VERSION;
 if(!version){
  if(!env.DINN_POLICY_PILOT_HASH)return null;
  if(!/^[a-f0-9]{64}$/.test(env.DINN_POLICY_PILOT_HASH))throw Error('Invalid policy pilot account digest.');
  return {version:'pilot-2026-12-10',tradingRisk:'Tokens launched through Dinn can change price quickly. Trading them carries no guarantee of profit. You could lose everything you spend.',terms:'https://dinnlabs.com/terms',privacy:'https://dinnlabs.com/privacy',preview:true};
 }
 if(version.startsWith('pilot-'))throw Error('Pilot versions are reserved for test acknowledgments.');
 const links=policyLinks(env);
 if(!links||!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(version))throw Error('A published policy release requires a version and both HTTPS policy URLs.');
 return {...links,version};
}

export function accountPolicy(env,owner){
 const policy=publishedPolicies(env);
 if(policy?.preview&&createHash('sha256').update(owner).digest('hex')!==env.DINN_POLICY_PILOT_HASH)return null;
 return policy;
}
