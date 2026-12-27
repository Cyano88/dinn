// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract Stock is ERC20 {
    constructor() ERC20("Local stock","TEST") {}
    function mint(address to,uint256 amount) external { _mint(to,amount); }
}

// Fixture only. Models separate Bankr entitlements and primary rounding.
contract Ledger {
    mapping(address=>bool) public restricted;
    mapping(address=>uint256) public owed;
    Stock public stock;
    constructor(Stock asset) { stock=asset; }
    function setClaimRestricted(bool flag) external { restricted[msg.sender]=flag; }
    function accrue(address primary,address secondary,uint256 amount) external {
        owed[primary]+=amount-amount/2;
        owed[secondary]+=amount/2;
    }
    function collectFees(bytes32) external returns(uint128,uint128) {
        uint256 amount=owed[msg.sender];
        delete owed[msg.sender];
        stock.mint(msg.sender,amount);
        return(0,uint128(amount));
    }
}
