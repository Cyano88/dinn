import {liveInput,verifySplit} from '../campaigns/live-rewards/terms.mjs';
import {attributedBaseData} from './base-builder-code.mjs';
import {freshPool,usdValue,usdNote} from './usd-display.mjs';
import {createLaunchClient} from '@bankr/launch-sdk';
import {encodeFunctionData,erc20Abi,formatUnits,formatEther,isAddress,keccak256,parseUnits,zeroAddress} from 'viem';
import {readContract,estimateGas,getGasPrice,getBalance} from 'viem/actions';
import {valuationQuestion} from '../public/stock-watch.js';
import {firstBuySimulation} from './bankr-first-buy-simulation.mjs';
import {marketSnapshot} from './base-stock-research.mjs';
import {baseStockLookup} from './base-stock-data.mjs';
import {serverRpcUrl} from './rpc-config.mjs';
import {bankrStartingValueGuidance,formatBankrStartingValueGuidance} from './bankr-starting-value-guidance.mjs';

export const BASE_WETH='0x4200000000000000000000000000000000000006';
export const BASE_USDC='0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';

// Bankr stores each launchpad payee's share of the remaining fee as a WAD.
const dinnShareBps=1000;
const dinnShareWad=BigInt(dinnShareBps)*10n**14n;
function matchesDinnFee(terms,treasury){
 const matches=shares=>shares?.length===1&&shares[0]===dinnShareWad;
 return terms?.payees?.length===1&&terms.payees[0]?.toLowerCase()===treasury.toLowerCase()
  &&matches(terms.steadySharesWad)&&(terms.decay?.on===false||terms.decay?.on===true&&matches(terms.decay.sharesWad));
}

function unitsForUsd(usd,price,decimals,roundUp=true){
 const parts=value=>{const text=String(value);if(!/^\d+(?:\.\d+)?$/.test(text))return null;const [whole,fraction='']=text.split('.');return {units:BigInt(whole+fraction),scale:10n**BigInt(fraction.length)};};
 const usdValue=parts(usd),priceValue=parts(price);
 if(!Number.isInteger(decimals)||decimals<0||decimals>36||!usdValue||!priceValue||usdValue.units<=0n||priceValue.units<=0n)return null;
 const numerator=usdValue.units*priceValue.scale*10n**BigInt(decimals),denominator=usdValue.scale*priceValue.units;
 return (numerator+(roundUp?denominator-1n:0n))/denominator;
}

function tokenAmount(raw,decimals){
 const value=formatUnits(raw,decimals);
 return value.includes('.')?value.replace(/0+$/,'').replace(/\.$/,''):value;
}

function stockReferenceFresh(stock,now=Date.now()){
 const price=Number(stock.referencePrice),updated=Date.parse(stock.referencePriceUpdatedAt||'');
 return Number.isFinite(price)&&price>0&&Number.isFinite(updated)&&updated<=now&&now-updated<=7*24*60*60*1000;
}

export function purchaseUsdEstimate(stock,amount,market,now=Date.now(),sourceOnly=false){
 const pool=freshPool(stock,market,now),checked=Date.parse(market?.checkedAt);
 if(!pool)return 'USD estimate unavailable.';
 const value=usdValue(amount,pool.tokenPriceUsd);
 if(!value)return 'USD estimate unavailable.';
 const date=new Date(checked).toISOString().slice(0,19).replace('T',' ');
 return (sourceOnly?'':'Estimated purchase value: '+value+' USD. ')+'[DEX Screener](https://dexscreener.com/base/'+pool.pairAddress+'), checked '+date+' UTC. Gas is separate.';
}

export async function bankrPairOptions({ticker,expectedPair},{env=process.env,lookup=baseStockLookup,client}={}){
 if(expectedPair!==undefined&&!isAddress(expectedPair))throw Error('Invalid Base pair address.');
 client??=createLaunchClient({chain:'base',rpcUrl:serverRpcUrl(8453,env)});
 const state=await client.status();
 if(!state.deployed||state.fork||state.paused||state.gated)return {status:'unavailable',pairs:[]};
 const pad=env.DINN_BANKR_BASE_LAUNCHPAD_ID;
 if(!pad||!/^([1-9]\d{0,76})$/.test(pad))return {status:'setup',pairs:[]};
 const launchpadId=BigInt(pad),settings=client.contracts().settings,pairs=[];
 const weth=await settings.padQuote(launchpadId,BASE_WETH);
 if(weth.launches)pairs.push({kind:'weth',symbol:'WETH',address:BASE_WETH,decimals:18});
 if(typeof ticker==='string'&&/^[A-Z][A-Z0-9.-]{0,12}$/.test(ticker)){
  const found=(await lookup(expectedPair?{address:expectedPair}:{query:ticker+'c'})).stocks;
  const stock=found.find(row=>row.symbol.toUpperCase()===ticker+'C'&&row.bankrPairSupported&&(!expectedPair||row.address.toLowerCase()===expectedPair.toLowerCase()));
  if(stock&&(await settings.padQuote(launchpadId,stock.address)).launches)pairs.push({kind:'stock',symbol:stock.symbol,address:stock.address,decimals:stock.decimals});
 }
 return {status:'ready',pairs};
}

function supplyChoices(knob){
 const min=BigInt(knob?.min??0n),max=BigInt(knob?.max??0n);
 return [[1000000000n,'1B'],[10000000000n,'10B'],[100000000000n,'100B']].filter(([value])=>value>=min&&value<=max).map(([value,label])=>({label,value:value.toString(),maximum:value===max}));
}

export async function bankrLaunchPreview({ticker,name,symbol,launcher,startFdv,supply,expectedPair,quoteKind='stock',quoteAddress,assets,openingPurchase},{viewerVault,readMarket=marketSnapshot,readBalance=async(client,address,owner)=>readContract(client,{address,abi:erc20Abi,functionName:'balanceOf',args:[owner]}),publishMetadata,env=process.env,lookup=baseStockLookup,client}={}){
 if(!['stock','weth'].includes(quoteKind)||quoteKind==='stock'&&(typeof ticker!=='string'||!/^[A-Z][A-Z0-9.-]{0,12}$/.test(ticker))||quoteKind==='weth'&&(ticker!==undefined||expectedPair!==undefined)||typeof name!=='string'||!name.trim()||name.length>40||typeof symbol!=='string'||!/^[A-Z0-9]{1,12}$/.test(symbol))throw Error('Invalid creator brief');
 if(supply!==undefined&&(typeof supply!=='string'||!/^[1-9]\d{0,11}$/.test(supply)))throw Error('Invalid token supply.');
 const providedClient=client;
 let simulatedPermission=false;
 client??=createLaunchClient({chain:'base',rpcUrl:serverRpcUrl(8453,env)});
 const state=await client.status();
 if(!state.deployed||state.fork)return {status:'unavailable',message:'Bankr launch contracts could not be verified on Base.'};
 if(state.paused)return {status:'paused',message:'Bankr has paused new Base launches. Your creator brief is ready to keep.'};
 if(state.gated)return {status:'gated',message:'Bankr currently restricts Base launches to its own launchpad. Your creator brief is ready to keep.'};
 const pad=env.DINN_BANKR_BASE_LAUNCHPAD_ID;
 if(!pad||!/^([1-9]\d{0,76})$/.test(pad))return {status:'setup',message:'You can keep this idea and its research. Launching a token on Base through Dinn is not available yet.'};
 const treasury=env.DINN_BANKR_BASE_FEE_RECIPIENT;
 if(!isAddress(treasury||'')||treasury.toLowerCase()===zeroAddress)return {status:'setup',message:'The Dinn Base fee wallet has not been configured.'};
 if(expectedPair!==undefined&&!isAddress(expectedPair))throw Error('Invalid Base pair address.');
 let stock;
 if(quoteKind==='weth'){
  if(quoteAddress&&quoteAddress.toLowerCase()!==BASE_WETH.toLowerCase())throw Error('Invalid Base WETH address.');
  stock={address:BASE_WETH,symbol:'WETH',decimals:18};
 }else{
  stock=(await lookup(expectedPair?{address:expectedPair}:{query:ticker+'c'})).stocks.find(row=>row.symbol.toUpperCase()===ticker+'C'&&row.bankrPairSupported&&(!expectedPair||row.address.toLowerCase()===expectedPair.toLowerCase()));
  if(!stock)return {status:'unsupported',message:'Dinn could not verify a Base stock pair for '+ticker+' in both the Coinbase and Bankr lists.'};
  if(quoteAddress&&quoteAddress.toLowerCase()!==stock.address.toLowerCase())throw Error('The selected stock pair changed. Check it again before launching.');
 }
 const launchpadId=BigInt(pad);
 const ordinary={launchpadId,launcher,feeRecipient:launcher,name,symbol,quote:stock.address};
 const input=viewerVault?liveInput(ordinary,viewerVault):ordinary;
 const settings=client.contracts().settings;
 const [padQuote,quoteTerms,launchpad,usdcTerms]=await Promise.all([settings.padQuote(launchpadId,stock.address),settings.quote(stock.address),settings.pad(launchpadId),settings.quote(BASE_USDC)]);
 if(!padQuote.launches)return {status:'unsupported',message:'This launchpad does not currently allow '+stock.symbol+' as the pairing asset.'};
 const effective=launchpad.atLaunch;
 const supplyKnob=effective?.knobs?.supply;
 const allowedSupplies=supplyChoices(supplyKnob),maxSupply=BigInt(supplyKnob?.max??0n);
 if(!allowedSupplies.length||maxSupply<=0n)return {status:'setup',message:'Dinn could not verify the current Bankr supply options. No launch review was prepared.'};
 let wholeSupply=null,supplyRaw=null;
 if(supply!==undefined){
  wholeSupply=BigInt(supply);
  if(!allowedSupplies.some(option=>BigInt(option.value)===wholeSupply))return {status:'supply',supplyOptions:allowedSupplies,message:'Choose one of the currently available supplies: '+allowedSupplies.map(option=>option.label).join(', ')+'.'};
  supplyRaw=wholeSupply*10n**18n;
  input.supply=supplyRaw;
 }
 const autoLpBps=Number(effective?.knobs?.autoLpBps?.default);
 if(!Number.isInteger(autoLpBps)||autoLpBps<0||autoLpBps>10000)return {status:'setup',message:'Dinn could not verify Bankr current automatic-liquidity share. No launch preview was prepared.'};
 input.autoLpBps=autoLpBps;
 let liquidity={enabled:autoLpBps>0,shareBps:autoLpBps,floor:null,cap:null,decimals:stock.decimals,referencePrice:null,referencePriceUpdatedAt:null,thresholdSource:null};
 const configuredFloor=padQuote.ownAmounts?padQuote.compoundFloor:quoteTerms.compoundFloor;
 const configuredCap=padQuote.ownAmounts?padQuote.compoundCap:quoteTerms.compoundCap;
 if(autoLpBps>0&&(configuredFloor===0n||configuredCap===0n)){
  if(!effective?.switches?.launchCompoundAmounts)return {status:'liquidity-configuration',message:'Bankr allows this stock pairing, but the Dinn launchpad has not enabled the minimum and limit needed for automatic liquidity on this quote. I have not prepared a launch with fee-funded liquidity switched off. Dinn needs one launchpad settings update before this stock pair can be reviewed.'};
  if(quoteKind!=='stock'||!stockReferenceFresh(stock))return {status:'liquidity-configuration',message:'Dinn could not verify a recent reference value for '+stock.symbol+' to set Bankr liquidity thresholds. No launch preview was prepared.'};
  if(!usdcTerms.listed||!Number.isInteger(usdcTerms.decimals)||usdcTerms.decimals<0||usdcTerms.decimals>36||usdcTerms.compoundFloor<=0n||usdcTerms.compoundCap<usdcTerms.compoundFloor)return {status:'liquidity-configuration',message:'Dinn could not verify Bankr current USDC liquidity thresholds. No launch preview was prepared.'};
  const floorUsd=formatUnits(usdcTerms.compoundFloor,usdcTerms.decimals),capUsd=formatUnits(usdcTerms.compoundCap,usdcTerms.decimals);
  const floor=unitsForUsd(floorUsd,stock.referencePrice,stock.decimals),cap=unitsForUsd(capUsd,stock.referencePrice,stock.decimals);
  if(!floor||!cap||floor<=0n||cap<floor)return {status:'liquidity-configuration',message:'Dinn could not calculate Bankr liquidity thresholds for '+stock.symbol+'. No launch preview was prepared.'};
  input.autoLp={floor,cap};
  liquidity={...liquidity,floor:floor.toString(),cap:cap.toString(),floorUsd,capUsd,referencePrice:String(stock.referencePrice),referencePriceUpdatedAt:stock.referencePriceUpdatedAt,thresholdSource:'Bankr live Base USDC thresholds converted at Coinbase reference value'};
 }
 if(autoLpBps>0){
  const floor=padQuote.ownAmounts?padQuote.compoundFloor:quoteTerms.compoundFloor;
  const cap=padQuote.ownAmounts?padQuote.compoundCap:quoteTerms.compoundCap;
  if(floor>0n&&cap>=floor){liquidity={...liquidity,floor:floor.toString(),cap:cap.toString(),decimals:quoteTerms.decimals||stock.decimals,thresholdSource:padQuote.ownAmounts?'Dinn launchpad quote settings':'Bankr quote settings'};}
 }
 if(autoLpBps>0&&(!liquidity.floor||!liquidity.cap))return {status:'liquidity-configuration',message:'Bankr live settings do not provide the minimum and limit needed for automatic liquidity on '+stock.symbol+'. No launch preview was prepared.'};
 const liquiditySummary=autoLpBps===0?'Automatic fee-funded liquidity is off in the current Dinn launchpad settings.':(()=>{
  const decimals=liquidity.decimals,floor=BigInt(liquidity.floor),cap=BigInt(liquidity.cap),share=(autoLpBps/100).toString().replace(/\.0$/,'');
  const amounts='after at least '+tokenAmount(floor,decimals)+' '+stock.symbol+' has accumulated, up to '+tokenAmount(cap,decimals)+' '+stock.symbol+' per addition';
  const usd=liquidity.floorUsd?' (about $'+Number(liquidity.floorUsd).toLocaleString('en-US',{maximumFractionDigits:2})+' to trigger and up to $'+Number(liquidity.capUsd).toLocaleString('en-US',{maximumFractionDigits:2})+' per addition at Coinbase reference value $'+Number(liquidity.referencePrice).toLocaleString('en-US',{maximumFractionDigits:4})+', updated '+new Date(liquidity.referencePriceUpdatedAt).toISOString().slice(0,10)+')':'';
  return 'Automatic liquidity: '+share+'% of the creator-side trading fees is assigned to locked pool liquidity. Bankr can add from that fee balance on later trades when its timing and price checks allow, '+amounts+usd+'. This adds liquidity from fees over time; it does not guarantee trading activity or pool depth.';
 })();
 if(!isAddress(launcher||''))return {status:'wallet',message:'Select your Base launch wallet to check this launch.'};
 if(supplyRaw===null){
  const choices=allowedSupplies.map(option=>option.label+(option.maximum?' · current maximum':''));
  return {status:'supply',supplyOptions:allowedSupplies,message:'Choose the token supply for '+name+' ($'+symbol+'): '+choices.join(', ')+'. The current maximum is '+new Intl.NumberFormat('en-US').format(Number(maxSupply))+' tokens. Reply '+allowedSupplies.map(option=>option.label).join(', ')+'. Nothing has been launched.'};
 }
 const markets=new Map();
 function currentMarket(address){
  const key=address.toLowerCase();
  if(!markets.has(key))markets.set(key,readMarket(key,{fetchImpl:fetch,signal:AbortSignal.timeout(3000)}).catch(()=>null));
  return markets.get(key);
 }
 async function amountUsd(amount,address){
  const market=await currentMarket(address);
  return usdNote(amount,freshPool({address},market,Date.now())?.tokenPriceUsd);
 }
 async function dollarPrice(address){
  return freshPool({address},await currentMarket(address),Date.now())?.tokenPriceUsd;
 }
 if(startFdv===undefined){
  // Native Pons config 0 at RH block 129324521: opening full-supply value = 1.68 ETH.
  // This is a Dinn benchmark; Bankr validates each quote and supply independently.
  const [ethPrice,pairPrice]=await Promise.all([dollarPrice(BASE_WETH),dollarPrice(stock.address)]);
  const dollars=Number((1.68*ethPrice).toFixed(2));
  const units=unitsForUsd(dollars,pairPrice,stock.decimals,false);
  if(units>0n){
   const suggested=formatUnits(units,stock.decimals);
   try{
    await client.plan({...input,startFdv:units});
    return {status:'valuation',supply:supplyRaw.toString(),message:'Suggested starting valuation: about '+usdValue(suggested,pairPrice)+' for the full supply ('+suggested+' '+stock.symbol+'). This sets the opening price. Your opening purchase is separate. Reply "use this value" or "change it".'};
   }catch{/* Keep custom entry available when Bankr cannot validate the benchmark. */}
  }
  const guidance=await bankrStartingValueGuidance({client,quote:stock.address,quoteSymbol:stock.symbol,quoteDecimals:stock.decimals});
  return {status:'valuation',supply:supplyRaw.toString(),guidance,message:formatBankrStartingValueGuidance(guidance,stock.symbol)+'\n\n'+valuationQuestion(stock.symbol)};
 }
 if(typeof startFdv==='string'&&startFdv.startsWith('$')){
  const dollarAmount=startFdv.slice(1);
  const units=/^\d{1,18}(?:\.\d{1,2})?$/.test(dollarAmount)&&unitsForUsd(dollarAmount,await dollarPrice(stock.address),stock.decimals,false);
  if(!units||units<=0n)return {status:'valuation',message:'I could not convert that dollar amount at a fresh price. '+valuationQuestion(stock.symbol)};
  startFdv=formatUnits(units,stock.decimals);
 }
 const askBuy='Would you like to buy some $'+symbol+' for your wallet at launch? Tell me a budget like $5, a token amount like 100,000 tokens, or a share like 0.1% of supply. You can also enter an amount in '+stock.symbol+' or say "skip purchase". Gas is separate.';
 const target=typeof openingPurchase==='string'&&/^(share|tokens):(\d{1,12}(?:\.\d{1,8})?)$/.exec(openingPurchase);
 if(target){
  const quantity=parseUnits(target[2],18);
  const targetRaw=target[1]==='share'?supplyRaw*quantity/(100n*10n**18n):quantity;
  if(targetRaw<=0n||targetRaw>=supplyRaw)return {status:'purchase',message:'Choose more than zero and less than the full supply, or say "skip purchase".'};
  if(typeof startFdv!=='string'||!/^\d{1,18}(?:\.\d{1,18})?$/.test(startFdv)||(startFdv.split('.')[1]?.length||0)>stock.decimals||parseUnits(startFdv,stock.decimals)<=0n)return {status:'valuation',message:valuationQuestion(stock.symbol)};
  const value=parseUnits(startFdv,stock.decimals)*targetRaw;
  const estimate=formatUnits((value+supplyRaw-1n)/supplyRaw,stock.decimals);
  const market=await currentMarket(stock.address);
  return {status:'purchase',message:'Your target is '+formatUnits(targetRaw,18)+' '+symbol+' ('+formatUnits(targetRaw*100n/wholeSupply,18)+'% of supply). At your chosen opening price that is about '+estimate+' '+stock.symbol+' before fees and price impact. '+purchaseUsdEstimate(stock,estimate,market)+'\n\nHow much would you like to spend? Enter a dollar budget or an amount in '+stock.symbol+', or say "skip purchase". I will show the estimated tokens before you approve.'};
 }
 const buying=openingPurchase!==undefined&&openingPurchase!=='skip';
 let usdEstimate='',openingPriceUsd,priceSource;
 if(buying){
  const marketRequest=()=>currentMarket(stock.address);
  const dollars=typeof openingPurchase==='string'&&/^usd:(\d{1,12}(?:\.\d{1,2})?)$/.exec(openingPurchase)?.[1];
  let market;
  if(dollars){
   market=await marketRequest();
   const price=freshPool(stock,market,Date.now())?.tokenPriceUsd;
   const units=unitsForUsd(dollars,price,stock.decimals,false);
   if(!units)return {status:'purchase',message:'I could not price that budget using a recent Base trade. '+askBuy};
   openingPurchase=formatUnits(units,stock.decimals);
  }
  if(typeof openingPurchase!=='string'||!/^\d{1,18}(?:\.\d+)?$/.test(openingPurchase)||!Number.isInteger(stock.decimals)||(openingPurchase.split('.')[1]?.length||0)>stock.decimals)return {status:'purchase',message:'Enter a positive amount with up to '+stock.decimals+' decimal places. '+askBuy};
  const amount=parseUnits(openingPurchase,stock.decimals);
  if(amount<=0n)return {status:'purchase',message:askBuy};
  const [balance,pricedMarket]=await Promise.all([readBalance(client.publicClient,stock.address,launcher),market===undefined?marketRequest():market]);
  openingPriceUsd=freshPool(stock,pricedMarket,Date.now())?.tokenPriceUsd;
  usdEstimate=purchaseUsdEstimate(stock,openingPurchase,pricedMarket);
  priceSource=openingPriceUsd?purchaseUsdEstimate(stock,openingPurchase,pricedMarket,Date.now(),true):'Gas is separate.';
  if(balance<amount){
   let swap='';
   if(quoteKind==='stock'){
    const [usdc,eth]=await Promise.allSettled([readBalance(client.publicClient,BASE_USDC,launcher),getBalance(client.publicClient,{address:launcher})]);
    const assets=[];
    if(usdc.status==='fulfilled'&&usdc.value>0n)assets.push(formatUnits(usdc.value,6)+' USDC'+await amountUsd(formatUnits(usdc.value,6),BASE_USDC));
    if(eth.status==='fulfilled'&&eth.value>0n)assets.push(formatEther(eth.value)+' ETH'+await amountUsd(formatEther(eth.value),BASE_WETH));
    if(assets.length){
     const budget=dollars&&balance===0n&&usdc.status==='fulfilled'&&usdc.value>=parseUnits(dollars,6)?dollars:null;
     swap=' You have '+assets.join(' and ')+' on Base. '+(budget?'Say "swap '+budget+' USDC" to review a quote.':'Tell me how much USDC or ETH to use for a swap quote.')+' Keep ETH for gas.';
    }
   }
   return {status:'purchase',fundingRequired:true,fundingPair:{address:stock.address,balance:String(balance)},message:openingPurchase+' '+stock.symbol+'. '+usdEstimate+'\n\nYour Base wallet holds '+formatUnits(balance,stock.decimals)+' '+stock.symbol+usdNote(formatUnits(balance,stock.decimals),openingPriceUsd)+'. Add '+formatUnits(amount-balance,stock.decimals)+' '+stock.symbol+usdNote(formatUnits(amount-balance,stock.decimals),openingPriceUsd)+' to cover this buy.'+swap+' Say "deposit instead" for your address, enter a smaller amount, or say "skip purchase".'};
  }
  input.devBuy={amount,slippageBps:100};
  if(!providedClient){
   const simulated=await firstBuySimulation(client,launcher,stock.address,amount);
   simulatedPermission=simulated!==client;client=simulated;
  }
 }
 let metadata;
 if(assets){
  metadata=await publishMetadata({description:assets.description,image:assets.image,website:assets.website,name,symbol});
  input.metadataUri=metadata.metadataUri;
 }
 let plan;
 try{
  if(startFdv!==undefined){
   if(typeof startFdv!=='string'||!/^\d{1,18}(?:\.\d{1,18})?$/.test(startFdv)||!Number.isInteger(stock.decimals)||(startFdv.split('.')[1]?.length||0)>stock.decimals)return {status:'valuation',message:'Enter a positive starting value in '+stock.symbol+' with up to '+stock.decimals+' decimal places. No launch was simulated.'};
   input.startFdv=parseUnits(startFdv,stock.decimals);if(input.startFdv<=0n)return {status:'valuation',message:'Enter a positive starting value in '+stock.symbol+'. No launch was simulated.'};
  }

  plan=await client.plan(input);
  if(viewerVault){
   verifySplit(plan.params,launcher,viewerVault);
   if(plan.params.vestingRecipient.toLowerCase()!==launcher.toLowerCase())throw Error('Vesting recipient changed.');
  }
  if(openingPurchase===undefined)return {status:'purchase',startFdv,liquidity,message:'Target starting valuation: '+startFdv+' '+stock.symbol+await amountUsd(startFdv,stock.address)+' for the full supply.\n\n'+askBuy};
 }catch(e){
  if(startFdv===undefined&&e?.code==='INVALID_PARAMS'&&e.detail?.includes('set startFdv'))return {status:'valuation',message:'Your token would trade against '+stock.symbol+' on Base through Bankr. The starting value sets the opening price for your token. You can try a value here without spending funds.\n\n'+valuationQuestion(stock.symbol)};
  if(startFdv!==undefined&&['INVALID_PARAMS','OUTSIDE_LAUNCHPAD_RANGE'].includes(e?.code)&&/startFdv|start market cap/i.test(e?.detail||''))return {status:'valuation',message:'That starting value is outside Bankr’s current allowed range for '+stock.symbol+'. No launch was simulated. '+valuationQuestion(stock.symbol)};
  if(buying&&simulatedPermission)return {status:'purchase',message:'Bankr could not verify a first-buy quote for this amount. Try another amount or say "skip purchase". No spending permission has been requested.'};
  if(buying&&['CREATOR_CAP_EXCEEDED','DEV_BUY_UNAVAILABLE'].includes(e?.code))return {status:'purchase',message:e.code==='CREATOR_CAP_EXCEEDED'?'That purchase exceeds the permitted size. Try a smaller amount or say "skip purchase".':'Bankr could not include this purchase in the launch. Say "skip purchase" to review a launch without it.'};
  throw e;
 }
 if(plan.resolved?.terms?.totalSupply!==input.supply)return {status:'supply-mismatch',message:'Bankr did not confirm the token supply you chose. No launch review was prepared.'};
 if(Number(plan.economics?.autoLpBps)!==autoLpBps)return {status:'liquidity-configuration',message:'Bankr did not confirm the automatic-liquidity share Dinn read from the launchpad. No launch preview was prepared.'};
 if(!matchesDinnFee(plan.resolved?.padTerms,treasury))return {status:'fee-mismatch',message:'The launchpad fee terms differ from the approved Dinn split. This launch preview is unavailable.'};
 if(openingPurchase===undefined)return {status:'purchase',liquidity,message:liquiditySummary+'\n\n'+askBuy};
 const sim=await client.simulate(plan);
 let buyText='No opening purchase.';
 if(buying){
  const minimum=plan.params.devBuyMinOut;
  if(plan.value!==0n||plan.params.devBuyAmountIn!==input.devBuy.amount||minimum<=0n||sim.devBuyOut<minimum)throw Error('Opening purchase simulation mismatch.');
  buyText='Your wallet spends '+openingPurchase+' '+stock.symbol+usdNote(openingPurchase,openingPriceUsd)+' for an estimated '+formatUnits(sim.devBuyOut,18)+' '+symbol+' ('+formatUnits(sim.devBuyOut*100n/wholeSupply,18)+'% of supply). Minimum received: '+formatUnits(minimum,18)+' '+symbol+' (1% price protection). '+priceSource;
  if(plan.approvals.length){
   const approval=plan.approvals[0],expected=encodeFunctionData({abi:erc20Abi,functionName:'approve',args:[plan.factory,input.devBuy.amount]});
   if(plan.approvals.length!==1||approval.chainId!==8453||approval.value!==0n||approval.from.toLowerCase()!==launcher.toLowerCase()||approval.to.toLowerCase()!==stock.address.toLowerCase()||approval.data.toLowerCase()!==expected.toLowerCase())throw Error('Unexpected purchase permission.');
   const data=attributedBaseData(expected);
   const gas=await estimateGas(client.publicClient,{account:launcher,to:stock.address,data});
   const price=await getGasPrice(client.publicClient);
   return {status:'approval',launcher,approval:{to:stock.address,data,from:launcher,expiry:Date.now()+180000},message:buyText+'\n\nAllow Bankr to spend exactly '+openingPurchase+' '+stock.symbol+usdNote(openingPurchase,openingPriceUsd)+' for this purchase? This permission is a separate transaction. Estimated execution fee: '+formatEther(gas*price)+' ETH'+await amountUsd(formatEther(gas*price),BASE_WETH)+' plus Base data fees. You will review the launch separately.'};
  }
 }

 if(simulatedPermission)return {status:'purchase',message:'Your spending permission changed during the check. Enter the amount again for a fresh launch review.'};
 if(sim.assumedApprovals||!isAddress(sim.token)||!/^0x[a-f0-9]{64}$/i.test(sim.poolId))throw Error('Incomplete launch simulation');
 let feeSummary='',execution;
 const percent=pips=>Number((pips/10000).toFixed(6));
 const split=plan.volumeSplit;
 if(split){
  const {buy,sell}=plan.economics;
  if(buy.steadyPips===sell.steadyPips&&buy.steadyPips===split.feePips){
   feeSummary=' Once opening fees end, the pool fee is '+percent(split.feePips)+'% of each trade. The creator allocation receives '+percent(split.creatorPips)+'% of the trade amount.';
   for(const [side,schedule] of [['Buy',buy],['Sell',sell]]){
    if(schedule.startPips!==schedule.steadyPips)feeSummary+=' '+side+' fees start at '+percent(schedule.startPips)+'% and reach '+percent(schedule.steadyPips)+'% after '+schedule.decaySecs+' seconds.';
   }
   if(plan.extension==null&&plan.value===0n&&plan.approvals.length===0&&plan.predictedToken.toLowerCase()===sim.token.toLowerCase()&&plan.poolId===sim.poolId){
    const tx=client.buildLaunchTx(plan);
    const expiry=Math.min(Number(plan.params.deadline)*1000,Date.now()+180000);
    if(tx.chainId!==8453||tx.from.toLowerCase()!==launcher.toLowerCase()||tx.to.toLowerCase()!==plan.factory.toLowerCase()||tx.value!==0n)throw Error('Unexpected launch transaction');
    if(Number.isSafeInteger(expiry)&&expiry>Date.now()&&tx.gas){
     const price=await getGasPrice(client.publicClient);
     const data=attributedBaseData(tx.data);
     const estimate=await estimateGas(client.publicClient,{account:launcher,to:tx.to,data,value:0n});
     const gas=estimate>tx.gas?estimate:tx.gas;
     execution={from:launcher,to:tx.to,data,gas:'0x'+gas.toString(16),callHash:keccak256(data),deadlineMs:Number(plan.params.deadline)*1000,expiry};
     feeSummary+=' Estimated Base execution gas allowance: '+formatEther(gas*price)+' ETH'+await amountUsd(formatEther(gas*price),BASE_WETH)+', plus the Base data fee.';
    }
   }
  }
 }
 return {status:'simulated',execution,liquidity,chainId:8453,launchpadId:pad,quote:stock.address,quoteSymbol:stock.symbol,quoteKind,launcher,supply:supplyRaw.toString(),startFdv:startFdv||null,predictedToken:sim.token,poolId:sim.poolId,creatorFeeRecipient:launcher,dinnFeeRecipient:treasury,dinnShareBps,creatorSideShareBps:10000-dinnShareBps,message:'Launch on Base with Dinn, powered by Bankr.\n\nBankr simulated '+name+' ($'+symbol+') paired with '+stock.symbol+' on Base. Supply: '+new Intl.NumberFormat('en-US').format(Number(wholeSupply))+' tokens. '+(startFdv?'Your target opening valuation for all '+symbol+' tokens together is '+startFdv+' '+stock.symbol+await amountUsd(startFdv,stock.address)+'. This sets the opening price. Choosing this value adds no funds to the pool. ':'')+liquiditySummary+'\n\nYou’ll earn creator fees in '+stock.symbol+' when people buy or sell your token. After Bankr and any referral fee, Dinn receives 10% of the remaining trading fees. The other 90% goes to creator-side allocations. Creator fee wallet: '+launcher+'.'+(viewerVault?' Viewer reserve: '+viewerVault+'.':'')+(metadata?'\n\nLogo: '+(metadata.doc.image||'Skipped')+'\n\nWebsite: '+(metadata.doc.external_url||'Skipped')+'\n\n':'')+'\n\n'+buyText+feeSummary+(execution?' Approve this launch in your wallet?':' This is a preview; nothing was signed or sent.')};
}
