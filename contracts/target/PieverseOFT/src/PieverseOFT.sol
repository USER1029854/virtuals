// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {OFT} from "@layerzerolabs/oft-evm/contracts/OFT.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title PieverseOFT
 * @notice LayerZero-compatible cross-chain OFT token for Pieverse
 * @dev Inherits from LayerZero's OFT contract with additional features:
 *      - Simple owner-based access control for minting
 *      - Whitelist system managed by multisig for restricted transfers
 *      - Time-locked transfers with grace period
 *      - Supply cap management across all chains
 */
contract PieverseOFT is OFT {
    /// @notice Maximum token supply across all chains (1 billion tokens)
    uint256 public constant MAX_SUPPLY = 1_000_000_000 * 10 ** 18;

    /// @notice Total supply tracked across all chains
    uint256 public supplyAllChains;

    /// @notice Timestamp when general transfers are allowed
    uint256 public transferAllowedTime;

    /// @notice Grace period end time for updating transferAllowedTime
    uint256 public ETA;

    /// @notice Multisig address for whitelist management
    address public multisig;

    /// @notice Mapping of whitelisted addresses that can transfer during restricted period
    mapping(address => bool) public isWhitelisted;

    /// @notice Mapping of minter addresses
    mapping(address => bool) public isMinter;

    /// @notice Event emitted when whitelist is updated
    event WhitelistUpdated(address indexed account, bool value);

    /// @notice Event emitted when minter status is updated
    event MinterUpdated(address indexed account, bool value);

    /// @notice Event emitted when transfer allowed time is updated
    event TransferAllowedTimeUpdated(uint256 newTimestamp);

    /// @notice Event emitted when tokens are minted
    event TokensMinted(address indexed to, uint256 amount);

    /**
     * @notice Constructor that initializes the Pieverse OFT token
     * @param _name Token name
     * @param _symbol Token symbol
     * @param _lzEndpoint LayerZero endpoint address for the current chain
     * @param _owner Owner address
     * @param _multisig Multisig address for whitelist management
     * @param _transferAllowedTime Timestamp when general transfers are allowed
     */
    constructor(
        string memory _name,
        string memory _symbol,
        address _lzEndpoint,
        address _owner,
        address _multisig,
        uint256 _transferAllowedTime
    ) OFT(_name, _symbol, _lzEndpoint, _owner) Ownable(_owner) {
        require(_owner != address(0), "Owner cannot be zero address");
        require(_multisig != address(0), "Multisig cannot be zero address");

        multisig = _multisig;
        isWhitelisted[_owner] = true;
        isMinter[_owner] = true;

        transferAllowedTime = _transferAllowedTime;

        // Mint initial supply depending on chain (Ethereum mainnet/Sepolia or BNB mainnet/Testnet)
        uint256 chainId;
        assembly {
            chainId := chainid()
        }

        // Mint 90% on Ethereum Mainnet or Sepolia testnet
        if (chainId == 1 || chainId == 11155111) {
            uint256 initialMint = MAX_SUPPLY * 90 / 100; // 90% of total supply
            _mint(_owner, initialMint);
            supplyAllChains += initialMint;
            emit TokensMinted(_owner, initialMint);
        }
        // Mint remaining 10% on BNB Mainnet or BNB Testnet
        else if (chainId == 56 || chainId == 97) {
            uint256 initialMint = MAX_SUPPLY * 10 / 100; // 10% of total supply
            _mint(_owner, initialMint);
            supplyAllChains += initialMint;
            emit TokensMinted(_owner, initialMint);
        }
    }

    /**
     * @dev Override _update to enforce transfer restrictions and whitelist
     * @param from Address of the sender
     * @param to Address of the recipient
     * @param value Amount of tokens to transfer
     */
    function _update(address from, address to, uint256 value) internal override {
        // Check if we're before the transfer allowed time
        if (block.timestamp < transferAllowedTime) {
            // Minting (from == address(0))
            if (from == address(0)) {
                require(isMinter[msg.sender], "Not authorized to mint");
            }
            // Burning (to == address(0)) - not allowed during restricted period
            else if (to == address(0)) {
                revert("Burning not allowed during restricted period");
            }
            // Regular transfers - check 'from' address is whitelisted
            else {
                require(isWhitelisted[from], "Not whitelisted for transfers during restricted period");
            }
        }

        super._update(from, to, value);

        // POF-2: Update supplyAllChains when tokens are burned
        if (to == address(0)) {
            supplyAllChains -= value;
        }
    }

    /**
     * @notice Mints new tokens
     * @dev Can only be called by minters
     * @param _to Address to receive minted tokens
     * @param _amount Amount of tokens to mint
     */
    function mint(address _to, uint256 _amount) external {
        require(isMinter[msg.sender], "Not authorized to mint");
        // POF-3: Use subtraction to avoid overflow
        require(_amount <= MAX_SUPPLY - supplyAllChains, "Exceeds max supply");
        _mint(_to, _amount);
        supplyAllChains += _amount;
        emit TokensMinted(_to, _amount);
    }

    /**
     * @notice Sets whether an address is a minter
     * @dev Only callable by owner
     * @param _address The address to set minter status for
     */
    function setMinter(address _address) external onlyOwner {
        bool value = !isMinter[_address];
        isMinter[_address] = value;
        emit MinterUpdated(_address, value);
    }

    /**
     * @notice Sets whether an address is whitelisted
     * @dev Only callable by multisig
     * @param _address The address to set whitelist status for
     */
    function setWhitelisted(address _address) external {
        require(msg.sender == multisig, "Only multisig can manage whitelist");
        bool value = !isWhitelisted[_address];
        isWhitelisted[_address] = value;
        emit WhitelistUpdated(_address, value);
    }

    /**
     * @notice Sets the transfer allowed time with grace period logic
     * @dev Only callable by multisig
     * @param newTimestamp New timestamp when transfers will be allowed
     */
    function setTransferAllowedTime(uint256 newTimestamp) external {
        require(msg.sender == multisig, "Only multisig can set transfer time");
        // Prevent setting past timestamps to avoid permanent time lock bypass
        require(newTimestamp > block.timestamp, "New timestamp must be in the future");
        // If we haven't reached the transferAllowedTime yet and no grace period is set
        if (transferAllowedTime > block.timestamp && ETA == 0) {
            transferAllowedTime = newTimestamp;
        } else {
            // Set grace period if not already set
            if (ETA == 0) {
                ETA = transferAllowedTime + 1 days;
            }
            require(newTimestamp <= ETA, "New timestamp exceeds grace period");
            transferAllowedTime = newTimestamp;
        }
        emit TransferAllowedTimeUpdated(newTimestamp);
    }

    /**
     * @notice Synchronizes the cross-chain supply tracking
     * @dev Only callable by owner. Manual sync function for cross-chain supply
     * @param _newSupply The new total supply across all chains
     */
    function syncSupplyAllChains(uint256 _newSupply) external onlyOwner {
        require(_newSupply <= MAX_SUPPLY, "New supply exceeds maximum");
        supplyAllChains = _newSupply;
    }

    /**
     * @notice Returns whether transfers are currently allowed based on timestamp
     * @return True if transfers are allowed
     */
    function areTransfersAllowed() public view returns (bool) {
        return block.timestamp >= transferAllowedTime;
    }
}
