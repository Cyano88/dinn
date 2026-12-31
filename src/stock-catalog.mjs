// Preserve the category IDs used by saved shows.
export const pairs=[
 ['NFLXc','METAc'],['NVDAc','TTWOc','MSFTc','AMDc','GMEc'],['AAPLc','GOOGLc','MSFTc'],
 ['NVDAc','GOOGLc','MSFTc','AMDc','AMZNc','METAc','AVGOc','MRVLc','MUc','ORCLc','INTCc','PLTRc'],['AMZNc','NFLXc'],['TSLAc'],
 ['NFLXc','AMZNc','DISc','AAPLc'],['MSTRc','CRCLc'],['SPCXc'],['HIMSc','LLYc','MRNAc'],
 ['CRCLc'],['AMZNc','MSFTc','AAPLc','TSLAc'],['AAPLc','GOOGLc','AMZNc'],['GOOGLc','MSFTc','AAPLc']
];
const bundled=new Set(pairs.flat());
export function localStockIcon(symbol){
 return bundled.has(symbol)?'/brand/stocks/'+symbol+'.png':null;
}
export function supportedPair(row,symbol){
 return bundled.has(symbol)&&(row.symbol===symbol||row.symbol===symbol.slice(0,-1))&&
  row.bankrPairSupported&&row.coinbase?.symbol===symbol&&row.coinbase.address===row.address&&
  !row.liquidityAdvisory?.illiquid&&!row.coinbase.pausedFeatures?.length;
}
