// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IERC20, SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// One contract per campaign. The issuer verifies research and Community membership offchain.
contract SantaRewards is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;
    address public immutable issuer;
    uint256 public immutable entryCap;
    uint256 public entriesLeft;
    mapping(address => bool) public entered;
    mapping(address => bool) public supported;
    struct Box { IERC20 token; uint96 amount; }
    struct Gift { Box box; address recipient; bool ownerPaid; bool recipientPaid; }
    Box[] private inventory;
    mapping(address => Gift) public gifts;
    bytes32 constant SHARE = keccak256("Share(address owner,address recipient,uint256 deadline)");

    event Funded(address indexed token, uint96 amountPerBox, uint32 count);
    event Drawn(address indexed owner, bool won);
    event Reserved(address indexed owner, address indexed token, uint96 amount);
    event Shared(address indexed owner, address indexed recipient, uint256 amount);
    event Paid(address indexed owner, address indexed to, address indexed token, bool recipientShare, uint256 amount);

    modifier onlyIssuer() { require(msg.sender == issuer, "issuer only"); _; }

    constructor(address campaignIssuer, address[] memory tokens, uint256 maxEntries) EIP712("Dinn Santa", "1") {
        require(campaignIssuer != address(0) && tokens.length > 0, "invalid configuration");
        require(maxEntries > 0 && maxEntries <= type(uint32).max, "invalid entry cap");
        entryCap = maxEntries;
        entriesLeft = maxEntries;
        issuer = campaignIssuer;
        for (uint256 i; i < tokens.length; ++i) {
            require(tokens[i].code.length > 0 && !supported[tokens[i]], "invalid token");
            supported[tokens[i]] = true;
        }
    }

    function boxesLeft() external view returns (uint256) { return inventory.length; }

    function fund(IERC20 token, uint96 amountPerBox, uint32 count) external onlyIssuer nonReentrant {
        require(supported[address(token)] && amountPerBox >= 4 && count > 0 && count <= 100, "invalid batch");
        require(entriesLeft == entryCap && inventory.length + count <= entryCap, "inventory sealed or full");
        uint256 total = uint256(amountPerBox) * count;
        uint256 beforeBalance = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), total);
        require(token.balanceOf(address(this)) == beforeBalance + total, "short funding");
        for (uint256 i; i < count; ++i) inventory.push(Box(token, amountPerBox));
        emit Funded(address(token), amountPerBox, count);
    }

    function draw(address owner, uint256 ticket, uint256 expectedEntries, uint256 expectedBoxes) external onlyIssuer {
        require(owner != address(0) && !entered[owner], "already entered or invalid owner");
        require(expectedEntries == entriesLeft && expectedBoxes == inventory.length && ticket < entriesLeft, "refresh draw");
        require(entriesLeft != entryCap || inventory.length > 0, "unfunded");
        entered[owner] = true;
        --entriesLeft;
        bool won = ticket < inventory.length;
        emit Drawn(owner, won);
        if (!won) return;
        gifts[owner].box = inventory[ticket];
        inventory[ticket] = inventory[inventory.length - 1];
        inventory.pop();
        Box memory box = gifts[owner].box;
        emit Reserved(owner, address(box.token), box.amount);
    }

    /// The issuer checks membership. The owner authorizes the exact recipient without paying gas.
    function share(address owner, address recipient, uint256 deadline, bytes calldata signature) external onlyIssuer {
        Gift storage gift = gifts[owner];
        require(gift.box.amount != 0 && gift.recipient == address(0), "gift unavailable");
        require(recipient != address(0) && recipient != owner && recipient != address(this), "invalid recipient");
        require(block.timestamp <= deadline, "expired");
        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(SHARE, owner, recipient, deadline)));
        require(SignatureChecker.isValidSignatureNow(owner, digest, signature), "invalid signature");
        gift.recipient = recipient;
        emit Shared(owner, recipient, uint256(gift.box.amount) * 30 / 100);
    }

    /// Any relayer can cover gas. The payout destinations are fixed by the signed share.
    function claim(address owner, bool recipientShare) external nonReentrant {
        Gift storage gift = gifts[owner];
        require(gift.recipient != address(0), "choose recipient first");
        uint256 shared = uint256(gift.box.amount) * 30 / 100;
        address to = recipientShare ? gift.recipient : owner;
        uint256 amount = recipientShare ? shared : gift.box.amount - shared;
        if (recipientShare) {
            require(!gift.recipientPaid, "already claimed");
            gift.recipientPaid = true;
        } else {
            require(!gift.ownerPaid, "already claimed");
            gift.ownerPaid = true;
        }
        gift.box.token.safeTransfer(to, amount);
        emit Paid(owner, to, address(gift.box.token), recipientShare, amount);
    }
}
