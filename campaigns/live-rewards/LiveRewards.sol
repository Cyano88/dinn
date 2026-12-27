// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";
import {CreatorGifts} from "./CreatorGifts.sol";

interface IFeeLedger {
    function setClaimRestricted(bool restricted) external;
    function collectFees(bytes32 bucketId) external returns (uint128, uint128);
}

// One immutable vault per launch. Bankr credits the community share directly.
// No fee-right transfer, upgrade, arbitrary call, or withdrawal entry point.
contract LiveRewards is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;
    address public immutable creator;
    address public immutable verifier;
    IERC20 public immutable stock;
    IFeeLedger public immutable ledger;
    CreatorGifts public immutable escrow;
    mapping(bytes32 => bool) public used;
    bytes32 private constant TYPEHASH = keccak256(
        "Drop(bytes32 nonce,bytes32 bucket,uint256 each,bytes32 recipientsHash,uint256 unlockAt,uint256 deadline)"
    );

    struct Drop {
        bytes32 nonce;
        bytes32 bucket;
        uint256 each;
        address[] recipients;
        uint256 unlockAt;
        uint256 deadline;
    }

    event Shared(bytes32 indexed batch, bytes32 indexed nonce, uint256 count, uint256 each, uint256 unlockAt);

    constructor(address owner, address signer, IERC20 asset, IFeeLedger bankr, CreatorGifts gifts)
        EIP712("Dinn LIVE", "1") {
        require(owner != address(0) && signer != address(0) && owner != signer, "Invalid roles");
        require(address(asset).code.length > 0 && address(bankr).code.length > 0 &&
                address(gifts).code.length > 0, "Missing contract");
        creator = owner;
        verifier = signer;
        stock = asset;
        ledger = bankr;
        escrow = gifts;
        bankr.setClaimRestricted(true);
    }

    function distribute(Drop calldata d, bytes calldata signature) external nonReentrant returns (bytes32 batch) {
        require(msg.sender == creator, "Creator only");
        require(block.timestamp < d.deadline && d.deadline <= block.timestamp + 60 && !used[d.nonce], "Expired or used");
        uint256 count = d.recipients.length;
        require(count != 0 && count <= 20 && d.each > 0, "Invalid size");
        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(TYPEHASH, d.nonce, d.bucket, d.each,
            keccak256(abi.encode(d.recipients)), d.unlockAt, d.deadline)));
        require(ECDSA.recover(digest, signature) == verifier, "Invalid audience");
        address previous;
        for (uint256 i; i < count; ++i) {
            address to = d.recipients[i];
            require(to > previous && to != creator && to != verifier && to != address(ledger) &&
                    to != address(this) && to != address(escrow) && to != address(stock), "Invalid viewer");
            previous = to;
        }
        used[d.nonce] = true;
        if (d.bucket != bytes32(0)) ledger.collectFees(d.bucket);
        batch = pay(d);
        emit Shared(batch, d.nonce, count, d.each, d.unlockAt);
    }


    struct Audience {
        bytes32 nonce;
        bytes32 bucket;
        bytes32 root;
        uint256 count;
        uint256 each;
        uint256 unlockAt;
        uint256 deadline;
    }

    bytes32 private constant AUDIENCE_TYPEHASH = keccak256(
        "Audience(bytes32 nonce,bytes32 bucket,bytes32 root,uint256 count,uint256 each,uint256 unlockAt,uint256 deadline)"
    );
    mapping(bytes32 => Audience) public audiences;
    mapping(bytes32 => mapping(address => bool)) public collected;
    mapping(bytes32 => uint256) public remaining;
    uint256 public reserved;
    event AudienceFunded(bytes32 indexed nonce, bytes32 indexed root, uint256 count, uint256 each, uint256 unlockAt);
    event Collected(bytes32 indexed nonce, address indexed viewer, uint256 amount);

    function fundEveryone(Audience calldata a, bytes calldata signature) external nonReentrant {
        require(msg.sender == creator, "Creator only");
        require(!used[a.nonce] && block.timestamp < a.deadline && a.deadline <= block.timestamp + 60, "Expired or used");
        require(a.root != bytes32(0) && a.count > 0 && a.each > 0, "Invalid audience");
        require(a.unlockAt == 0 || (a.unlockAt > block.timestamp && a.unlockAt <= block.timestamp + 366 days), "Invalid date");
        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(AUDIENCE_TYPEHASH, a)));
        require(ECDSA.recover(digest, signature) == verifier, "Invalid signature");
        used[a.nonce] = true;
        if (a.bucket != bytes32(0)) ledger.collectFees(a.bucket);
        reserved += a.each * a.count;
        require(stock.balanceOf(address(this)) >= reserved, "Insufficient rewards");
        audiences[a.nonce] = a;
        remaining[a.nonce] = a.count;
        emit AudienceFunded(a.nonce, a.root, a.count, a.each, a.unlockAt);
    }

    // Anyone can cover gas. A proof can only pay the wallet bound to its leaf.
    function collect(bytes32 nonce, address viewer, bytes32[] calldata proof) external nonReentrant {
        Audience storage a = audiences[nonce];
        require(remaining[nonce] > 0 && !collected[nonce][viewer], "No gift");
        require(block.timestamp >= a.unlockAt, "Locked");
        require(viewer != address(0) && viewer != address(0xdead) && viewer != creator && viewer != verifier &&
            viewer != address(this) && viewer != address(ledger) && viewer != address(stock) && viewer != address(escrow), "Invalid viewer");
        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(address(this), nonce, viewer))));
        require(MerkleProof.verifyCalldata(proof, a.root, leaf), "Invalid proof");
        uint256 balance = stock.balanceOf(address(this));
        require(balance >= reserved, "Reserve shortfall");
        uint256 beforeViewer = stock.balanceOf(viewer);
        collected[nonce][viewer] = true;
        remaining[nonce]--;
        reserved -= a.each;
        stock.safeTransfer(viewer, a.each);
        require(stock.balanceOf(address(this)) == balance - a.each &&
                stock.balanceOf(viewer) == beforeViewer + a.each, "Wrong payment");
        emit Collected(nonce, viewer, a.each);
    }

    function pay(Drop calldata d) private returns (bytes32 batch) {
        uint256 total = d.each * d.recipients.length;
        uint256 balance = stock.balanceOf(address(this));
        require(balance >= reserved + total, "Insufficient rewards");
        stock.forceApprove(address(escrow), total);
        address[] memory empty = new address[](0);
        if (d.unlockAt == 0) batch = escrow.distribute(d.nonce, stock, d.each, d.recipients, empty, 0);
        else batch = escrow.distribute(d.nonce, stock, d.each, empty, d.recipients, d.unlockAt);
        stock.forceApprove(address(escrow), 0);
        require(stock.balanceOf(address(this)) == balance - total, "Wrong debit");
    }
}
