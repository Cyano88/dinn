// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;
// Simulation fixture only. Uses the factory's own pool key and settles the
// secondary sale atomically. Never included in the viewer vault bytecode.
struct Key { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }
struct Params { bool zeroForOne; int256 amountSpecified; uint160 sqrtPriceLimitX96; }
interface Factory {function poolOf(address token) external view returns (bytes32,Key memory);}
interface Manager {
 function unlock(bytes calldata data) external returns (bytes memory);
 function swap(Key calldata key,Params calldata p,bytes calldata data) external returns (int256);
 function sync(address asset) external;
 function settle() external payable returns(uint256);
 function take(address asset,address to,uint256 amount) external;
}
interface Asset {
 function balanceOf(address) external view returns(uint256);
 function transferFrom(address,address,uint256) external returns(bool);
}
contract SaleFixture {
 Manager constant manager=Manager(address(uint160(0x00498581ff718922c3f8e6a244956af099b2652b2b)));
 function sell(address factory,address token,address quote) external {
  manager.unlock(abi.encode(msg.sender,factory,token,quote));
 }
 function unlockCallback(bytes calldata data) external returns(bytes memory){
  require(msg.sender==address(manager));
  (address seller,address factory,address token,address quote)=abi.decode(data,(address,address,address,address));
  (,Key memory key)=Factory(factory).poolOf(token);
  bool zero=token==key.currency0;
  require((zero?key.currency1:key.currency0)==quote);
  uint256 amount=Asset(token).balanceOf(seller)/2;
  int256 d=manager.swap(key,Params(zero,-int256(amount),zero?4295128740:1461446703485210103287273052203988822378723970341),"");
  int128 a=int128(d>>128);
  int128 b=int128(d);
  require((zero?a:b)<0&&(zero?b:a)>0);
  uint256 cost=uint128(-(zero?a:b));
  manager.sync(token);
  require(Asset(token).transferFrom(seller,address(manager),cost));
  require(manager.settle()==cost);
  manager.take(quote,seller,uint128(zero?b:a));
  return "";
 }
}
