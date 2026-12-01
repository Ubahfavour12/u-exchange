// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title U-Exchange P2P escrow
/// @notice Sellers lock crypto (the network's own coin, e.g. ETH or BNB, or an approved token); buyers pay naira off-chain;
/// the seller releases, or arbiters decide a dispute by majority (2 of 3, 3 of 5).
/// Users keep their own keys: only this contract holds coins, and only for open offers and trades.
contract UExchangeEscrow is ReentrancyGuard {
    using SafeERC20 for IERC20;

    address public constant NATIVE = address(0); // the network's own coin: ETH on Ethereum/Base, BNB on BNB Smart Chain, POL on Polygon
    uint256 public constant PAYMENT_WINDOW = 30 minutes;
    uint256 public constant MAX_FEE_BPS = 50; // 0.5%, paid by the seller only

    enum Status { None, Open, Paid, Disputed, Released, Cancelled, Refunded }

    struct Offer {
        address seller;
        address token;
        uint256 remaining; // coins still for sale
        uint256 feeRemaining; // seller's locked fee for `remaining`
        uint256 priceKobo; // naira (in kobo) per whole coin
        uint256 minTrade;
        uint16 feeBps; // fee rate fixed when the offer was made
    }

    struct Trade {
        uint256 offerId;
        address seller;
        address buyer;
        address token;
        uint256 amount;
        uint256 fee; // from the seller's lock; never charged to the buyer
        uint256 nairaKobo;
        uint64 deadline;
        Status status;
    }

    /// @notice Governance wallet (should be a multisig such as a Safe): approves coins, sets arbiters and fees.
    address public admin;
    address public feeRecipient;
    uint16 public feeBps; // 0 during launch

    mapping(address => bool) public tokenAllowed;
    mapping(address => uint8) public tokenDecimals;

    address[] private arbiters;
    mapping(address => bool) public isArbiter;
    /// @dev 0 = no vote, 1 = to buyer, 2 = to seller. Only votes of current arbiters count.
    mapping(uint256 => mapping(address => uint8)) public voteOf;

    uint256 public nextOfferId;
    uint256 public nextTradeId;
    mapping(uint256 => Offer) public offers;
    mapping(uint256 => Trade) public trades;

    event OfferCreated(uint256 indexed offerId, address indexed seller, address indexed token, uint256 amount, uint256 priceKobo, uint256 minTrade);
    event OfferCancelled(uint256 indexed offerId, uint256 refunded);
    event TradeOpened(uint256 indexed tradeId, uint256 indexed offerId, address indexed buyer, uint256 amount, uint256 nairaKobo, uint64 deadline);
    event PaymentMarked(uint256 indexed tradeId);
    event Released(uint256 indexed tradeId, address indexed buyer, uint256 amount, uint256 fee);
    event TradeCancelled(uint256 indexed tradeId);
    event Disputed(uint256 indexed tradeId, address indexed by);
    event Voted(uint256 indexed tradeId, address indexed arbiter, bool toBuyer);
    event DisputeResolved(uint256 indexed tradeId, bool toBuyer);
    event TokenSet(address indexed token, bool allowed);
    event ArbitersSet(address[] arbiters);
    event FeeSet(uint16 feeBps, address recipient);
    event AdminChanged(address admin);

    error NotAdmin();
    error NotAllowed();
    error BadAmount();
    error BadPayment();
    error NotFound();
    error NotSeller();
    error NotBuyer();
    error NotParty();
    error NotArbiter();
    error OwnOffer();
    error WrongStatus();
    error WindowClosed();
    error WindowOpen();
    error BadNaira();
    error BadArbiters();
    error FeeTooHigh();
    error TransferFailed();

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    constructor(address admin_, address[] memory arbiters_) {
        admin = admin_;
        feeRecipient = admin_;
        tokenAllowed[NATIVE] = true;
        tokenDecimals[NATIVE] = 18;
        _setArbiters(arbiters_);
    }

    // ---------------- Sellers ----------------

    /// @notice Lock `amount` coins (plus the seller fee, if any) for sale at `priceKobo` naira-kobo per whole coin.
    function createOffer(address token, uint256 amount, uint256 priceKobo, uint256 minTrade) external payable nonReentrant returns (uint256 id) {
        if (!tokenAllowed[token]) revert NotAllowed();
        if (priceKobo == 0 || minTrade == 0 || amount < minTrade) revert BadAmount();
        uint256 fee = (amount * feeBps) / 10_000;
        _pull(token, amount + fee);
        id = nextOfferId++;
        offers[id] = Offer(msg.sender, token, amount, fee, priceKobo, minTrade, feeBps);
        emit OfferCreated(id, msg.sender, token, amount, priceKobo, minTrade);
    }

    /// @notice Withdraw an offer. Coins (and fee) not yet in a trade go back to the seller.
    function cancelOffer(uint256 offerId) external nonReentrant {
        Offer memory o = offers[offerId];
        if (o.seller == address(0)) revert NotFound();
        if (o.seller != msg.sender) revert NotSeller();
        delete offers[offerId];
        uint256 refund = o.remaining + o.feeRemaining;
        _push(o.token, o.seller, refund);
        emit OfferCancelled(offerId, refund);
    }

    // ---------------- Buyers ----------------

    /// @notice Start buying `amount` from an offer; the buyer must then pay the naira within 30 minutes.
    function openTrade(uint256 offerId, uint256 amount) external nonReentrant returns (uint256 id) {
        Offer storage o = offers[offerId];
        if (o.seller == address(0)) revert NotFound();
        if (o.seller == msg.sender) revert OwnOffer();
        if (amount == 0 || amount > o.remaining) revert BadAmount();
        if (amount < o.minTrade && amount != o.remaining) revert BadAmount(); // the last bit may be below the minimum
        uint256 nairaKobo = nairaFor(o.token, amount, o.priceKobo);
        if (nairaKobo == 0) revert BadNaira();

        uint256 fee = (amount * o.feeBps) / 10_000;
        o.remaining -= amount;
        o.feeRemaining -= fee; // never underflows: floor(a)+floor(b) <= floor(a+b)
        id = nextTradeId++;
        uint64 deadline = uint64(block.timestamp + PAYMENT_WINDOW);
        trades[id] = Trade(offerId, o.seller, msg.sender, o.token, amount, fee, nairaKobo, deadline, Status.Open);
        if (o.remaining == 0) {
            address seller = o.seller;
            address token = o.token;
            uint256 dust = o.feeRemaining; // fee rounding left over
            delete offers[offerId];
            if (dust > 0) _push(token, seller, dust);
        }
        emit TradeOpened(id, offerId, msg.sender, amount, nairaKobo, deadline);
    }

    /// @notice Buyer: "I have sent the naira."
    function markPaid(uint256 tradeId) external {
        Trade storage t = trades[tradeId];
        if (t.buyer != msg.sender) revert NotBuyer();
        if (t.status != Status.Open) revert WrongStatus();
        if (block.timestamp > t.deadline) revert WindowClosed();
        t.status = Status.Paid;
        emit PaymentMarked(tradeId);
    }

    // ---------------- Both sides ----------------

    /// @notice Seller: "I received the naira" - the coins go to the buyer (the seller's fee, if any, to U-Exchange).
    function release(uint256 tradeId) external nonReentrant {
        Trade storage t = trades[tradeId];
        if (t.seller != msg.sender) revert NotSeller();
        if (t.status != Status.Open && t.status != Status.Paid) revert WrongStatus();
        _payBuyer(tradeId, t);
    }

    /// @notice Cancel an unpaid trade: the buyer any time, anyone once the payment window has passed.
    function cancelTrade(uint256 tradeId) external nonReentrant {
        Trade storage t = trades[tradeId];
        if (t.status != Status.Open) revert WrongStatus();
        if (msg.sender != t.buyer && block.timestamp <= t.deadline) revert WindowOpen();
        t.status = Status.Cancelled;
        Offer storage o = offers[t.offerId];
        if (o.seller != address(0)) {
            o.remaining += t.amount; // back on sale
            o.feeRemaining += t.fee;
        } else {
            _push(t.token, t.seller, t.amount + t.fee);
        }
        emit TradeCancelled(tradeId);
    }

    /// @notice Either side flags a paid trade for the arbiters.
    function dispute(uint256 tradeId) external {
        Trade storage t = trades[tradeId];
        if (msg.sender != t.buyer && msg.sender != t.seller) revert NotParty();
        if (t.status != Status.Paid) revert WrongStatus();
        t.status = Status.Disputed;
        emit Disputed(tradeId, msg.sender);
    }

    // ---------------- Arbiters ----------------

    /// @notice Votes needed to settle a dispute: more than half of the current arbiters.
    function threshold() public view returns (uint256) {
        return arbiters.length / 2 + 1;
    }

    function getArbiters() external view returns (address[] memory) {
        return arbiters;
    }

    /// @notice Arbiter vote. Settles as soon as a majority of current arbiters agree.
    function voteDispute(uint256 tradeId, bool toBuyer) external nonReentrant {
        if (!isArbiter[msg.sender]) revert NotArbiter();
        Trade storage t = trades[tradeId];
        if (t.status != Status.Disputed) revert WrongStatus();
        uint8 side = toBuyer ? 1 : 2;
        voteOf[tradeId][msg.sender] = side;
        emit Voted(tradeId, msg.sender, toBuyer);

        uint256 votes;
        for (uint256 i; i < arbiters.length; i++) if (voteOf[tradeId][arbiters[i]] == side) votes++;
        if (votes < threshold()) return;
        emit DisputeResolved(tradeId, toBuyer);
        if (toBuyer) {
            _payBuyer(tradeId, t);
        } else {
            t.status = Status.Refunded;
            _push(t.token, t.seller, t.amount + t.fee);
        }
    }

    // ---------------- Admin (multisig) ----------------

    function setToken(address token, bool allowed) external onlyAdmin {
        if (token == NATIVE) revert NotAllowed();
        tokenAllowed[token] = allowed;
        if (allowed) tokenDecimals[token] = IERC20Metadata(token).decimals();
        emit TokenSet(token, allowed);
    }

    function setArbiters(address[] calldata list) external onlyAdmin {
        _setArbiters(list);
    }

    /// @notice Seller fee, at most 0.5%. Applies to offers created after the change.
    function setFee(uint16 bps, address recipient) external onlyAdmin {
        if (bps > MAX_FEE_BPS) revert FeeTooHigh();
        if (recipient == address(0)) revert BadPayment();
        feeBps = bps;
        feeRecipient = recipient;
        emit FeeSet(bps, recipient);
    }

    function setAdmin(address newAdmin) external onlyAdmin {
        if (newAdmin == address(0)) revert NotAdmin();
        admin = newAdmin;
        emit AdminChanged(newAdmin);
    }

    // ---------------- Helpers ----------------

    /// @notice Naira (kobo) owed for `amount` of `token` at `priceKobo` per whole coin, rounded down.
    function nairaFor(address token, uint256 amount, uint256 priceKobo) public view returns (uint256) {
        return (amount * priceKobo) / (10 ** tokenDecimals[token]);
    }

    function _setArbiters(address[] memory list) private {
        if (list.length < 3) revert BadArbiters();
        for (uint256 i; i < arbiters.length; i++) isArbiter[arbiters[i]] = false;
        for (uint256 i; i < list.length; i++) {
            if (list[i] == address(0) || isArbiter[list[i]]) revert BadArbiters(); // no zero, no duplicates
            isArbiter[list[i]] = true;
        }
        arbiters = list;
        emit ArbitersSet(list);
    }

    function _payBuyer(uint256 tradeId, Trade storage t) private {
        t.status = Status.Released;
        _push(t.token, t.buyer, t.amount);
        if (t.fee > 0) _push(t.token, feeRecipient, t.fee);
        emit Released(tradeId, t.buyer, t.amount, t.fee);
    }

    /// @dev Takes exactly `total` from the seller; rejects tokens that charge a fee on transfer.
    function _pull(address token, uint256 total) private {
        if (token == NATIVE) {
            if (msg.value != total) revert BadPayment();
            return;
        }
        if (msg.value != 0) revert BadPayment();
        uint256 before = IERC20(token).balanceOf(address(this));
        IERC20(token).safeTransferFrom(msg.sender, address(this), total);
        if (IERC20(token).balanceOf(address(this)) - before != total) revert BadPayment();
    }

    function _push(address token, address to, uint256 amount) private {
        if (amount == 0) return;
        if (token == NATIVE) {
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert TransferFailed();
        } else {
            IERC20(token).safeTransfer(to, amount);
        }
    }
}
