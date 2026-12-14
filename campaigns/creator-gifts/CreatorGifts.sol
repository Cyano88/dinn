// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract CreatorGifts is ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Batch {
        IERC20 stock;
        uint256 share;
        uint256 unlockAt;
    }

    mapping(bytes32 => Batch) public batches;
    mapping(bytes32 => mapping(address => bool)) public reserved;
    mapping(IERC20 => uint256) public outstanding;

    event Funded(bytes32 indexed id, address indexed creator, IERC20 indexed stock, uint256 share, uint256 unlockAt);
    event Reserved(bytes32 indexed id, address indexed recipient);
    event Delivered(bytes32 indexed id, address indexed recipient);

    // Both arrays must come from a single deduplicated, reviewed wallet snapshot.
    function distribute(bytes32 nonce, IERC20 stock, uint256 share, address[] calldata immediate,
        address[] calldata locked, uint256 unlockAt) external nonReentrant returns (bytes32 id) {
        id = keccak256(abi.encode(msg.sender, nonce));
        require(address(batches[id].stock) == address(0), "Already funded");
        require(address(stock).code.length > 0 && share > 0, "Invalid gift");
        require(locked.length == 0 ? unlockAt == 0 :
            unlockAt > block.timestamp && unlockAt <= block.timestamp + 366 days, "Invalid date");
        uint256 count = immediate.length + locked.length;
        require(count > 0, "Empty batch");
        batches[id] = Batch(stock, share, unlockAt);
        deposit(stock, share * count);
        outstanding[stock] += locked.length * share;
        emit Funded(id, msg.sender, stock, share, unlockAt);
        address previous;
        for (uint256 i; i < locked.length; ++i) {
            address recipient = locked[i];
            validate(recipient, previous, stock);
            previous = recipient;
            reserved[id][recipient] = true;
            emit Reserved(id, recipient);
        }
        previous = address(0);
        for (uint256 i; i < immediate.length; ++i) {
            address recipient = immediate[i];
            validate(recipient, previous, stock);
            require(!reserved[id][recipient], "Duplicate recipient");
            previous = recipient;
            pay(id, recipient);
        }
    }

    function deposit(IERC20 stock, uint256 amount) private {
        uint256 beforeBalance = stock.balanceOf(address(this));
        require(beforeBalance >= outstanding[stock], "Reserve shortfall");
        uint256 creatorBefore = stock.balanceOf(msg.sender);
        stock.safeTransferFrom(msg.sender, address(this), amount);
        require(stock.balanceOf(address(this)) == beforeBalance + amount, "Short deposit");
        require(creatorBefore >= amount && stock.balanceOf(msg.sender) == creatorBefore - amount, "Unexpected creator debit");
    }

    function validate(address recipient, address previous, IERC20 stock) private view {
        require(recipient > previous && recipient != msg.sender && recipient != address(this)
            && recipient != address(stock) && recipient != address(0xdead), "Invalid recipient order or address");
    }

    function collect(bytes32 id) external nonReentrant {
        require(reserved[id][msg.sender], "No gift");
        require(block.timestamp >= batches[id].unlockAt, "Locked");
        delete reserved[id][msg.sender];
        outstanding[batches[id].stock] -= batches[id].share;
        pay(id, msg.sender);
    }

    function pay(bytes32 id, address recipient) private {
        Batch memory batch = batches[id];
        uint256 escrowBefore = batch.stock.balanceOf(address(this));
        require(escrowBefore >= outstanding[batch.stock] + batch.share, "Reserve shortfall");
        uint256 beforeBalance = batch.stock.balanceOf(recipient);
        batch.stock.safeTransfer(recipient, batch.share);
        require(batch.stock.balanceOf(address(this)) == escrowBefore - batch.share, "Unexpected escrow debit");
        require(batch.stock.balanceOf(recipient) == beforeBalance + batch.share, "Short payment");
        emit Delivered(id, recipient);
    }
}
