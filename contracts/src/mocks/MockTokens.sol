// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// Test-only token with any decimals (USDT on BNB Smart Chain uses 18, cNGN 6).
contract MockToken is ERC20 {
    uint8 private immutable dec;
    constructor(string memory symbol, uint8 decimals_) ERC20(symbol, symbol) { dec = decimals_; }
    function decimals() public view override returns (uint8) { return dec; }
    function mint(address to, uint256 amount) external { _mint(to, amount); }
}

/// Test-only token that burns 1% on every transfer; the escrow must refuse it.
contract FeeOnTransferToken is ERC20 {
    constructor() ERC20("FOT", "FOT") {}
    function mint(address to, uint256 amount) external { _mint(to, amount); }
    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0)) {
            uint256 burn = value / 100;
            super._update(from, address(0), burn);
            value -= burn;
        }
        super._update(from, to, value);
    }
}
