import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface TreasuryData {
  id: string;
  name: string;
  encryptedBalance: string;
  publicValue1: number;
  publicValue2: number;
  description: string;
  creator: string;
  timestamp: number;
  isVerified?: boolean;
  decryptedValue?: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [treasuries, setTreasuries] = useState<TreasuryData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingTreasury, setCreatingTreasury] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending", 
    message: "" 
  });
  const [newTreasuryData, setNewTreasuryData] = useState({ name: "", balance: "", description: "" });
  const [selectedTreasury, setSelectedTreasury] = useState<TreasuryData | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [userHistory, setUserHistory] = useState<any[]>([]);
  const [systemNotifications, setSystemNotifications] = useState<any[]>([]);
  const [stats, setStats] = useState({ totalValue: 0, verifiedCount: 0, recentActivity: 0, avgSize: 0 });

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting } = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) return;
      if (isInitialized || fhevmInitializing) return;
      
      try {
        setFhevmInitializing(true);
        await initialize();
      } catch (error) {
        console.error('Failed to initialize FHEVM:', error);
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };

    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      try {
        await loadData();
        if (isConnected) {
          const contract = await getContractReadOnly();
          if (contract) setContractAddress(await contract.getAddress());
        }
      } catch (error) {
        console.error('Failed to load data:', error);
      } finally {
        setLoading(false);
      }
    };

    loadDataAndContract();
  }, [isConnected]);

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) {
        console.warn('No contract available');
        setTreasuries([]);
        return;
      }
      
      const businessIds = await contract.getAllBusinessIds();
      const treasuriesList: TreasuryData[] = [];
      
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          treasuriesList.push({
            id: businessId,
            name: businessData.name,
            encryptedBalance: businessId,
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            description: businessData.description,
            creator: businessData.creator,
            timestamp: Number(businessData.timestamp),
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          });
        } catch (e) {
          console.error('Error loading treasury data:', e);
        }
      }
      
      setTreasuries(treasuriesList);
      updateStats(treasuriesList);
    } catch (e) {
      console.error('Failed to load data from blockchain:', e);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Failed to load data from blockchain" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      setTreasuries([]);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const updateStats = (data: TreasuryData[]) => {
    const totalValue = data.reduce((sum, t) => sum + (t.decryptedValue || 0), 0);
    const verifiedCount = data.filter(t => t.isVerified).length;
    const recentActivity = data.filter(t => Date.now()/1000 - t.timestamp < 86400).length;
    const avgSize = data.length > 0 ? totalValue / data.length : 0;
    setStats({ totalValue, verifiedCount, recentActivity, avgSize });
  };

  const handleCreateClick = () => {
    if (!isConnected) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to create treasury" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    if (!isInitialized || fhevmInitializing) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM initialization pending" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    setShowCreateModal(true);
  };

  const createTreasury = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    setCreatingTreasury(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating treasury with FHE..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      const balanceValue = parseInt(newTreasuryData.balance) || 0;
      const businessId = `treasury-${Date.now()}`;
      
      const encryptedResult = await encrypt(contractAddress, address, balanceValue);
      
      const tx = await contract.createBusinessData(
        businessId,
        newTreasuryData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        0,
        0,
        newTreasuryData.description
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for transaction..." });
      await tx.wait();
      
      setTransactionStatus({ visible: true, status: "success", message: "Treasury created!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      addUserHistory("Created treasury", newTreasuryData.name);
      addNotification("New treasury created", `${newTreasuryData.name} added to system`);
      
      await loadData();
      setShowCreateModal(false);
      setNewTreasuryData({ name: "", balance: "", description: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected" 
        : "Creation failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingTreasury(false); 
    }
  };

  const handleDecryptClick = async (businessId: string) => {
    if (!isConnected) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to decrypt" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    
    return await decryptData(businessId);
  };

  const decryptData = async (businessId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    
    setIsDecrypting(true);
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      
      const businessData = await contractRead.getBusinessData(businessId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        
        addUserHistory("Viewed verified treasury", businessId);
        return storedValue;
      }
      
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      
      const encryptedValueHandle = await contractRead.getEncryptedValue(businessId);
      
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(businessId, abiEncodedClearValues, decryptionProof)
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying decryption..." });
      
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      
      await loadData();
      addUserHistory("Decrypted treasury", businessId);
      addNotification("Data decrypted", `Treasury ${businessId} verified on-chain`);
      
      setTransactionStatus({ visible: true, status: "success", message: "Data decrypted and verified!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      return Number(clearValue);
      
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        
        await loadData();
        return null;
      }
      
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed: " + (e.message || "Unknown error") 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  const addUserHistory = (action: string, details: string) => {
    const newEntry = {
      timestamp: new Date().toISOString(),
      action,
      details,
      user: address
    };
    setUserHistory(prev => [newEntry, ...prev.slice(0, 9)]);
  };

  const addNotification = (title: string, message: string) => {
    const newNotif = {
      id: Date.now(),
      title,
      message,
      timestamp: new Date().toISOString(),
      read: false
    };
    setSystemNotifications(prev => [newNotif, ...prev]);
  };

  const handleCheckAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) throw new Error("Contract not available");
      
      const isAvailable = await contract.isAvailable();
      if (isAvailable) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "System available for FHE operations" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      }
    } catch (error) {
      console.error('Availability check failed:', error);
    }
  };

  const filteredTreasuries = treasuries.filter(t => 
    t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    t.description.toLowerCase().includes(searchQuery.toLowerCase())
  );

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading Confidential DAO Treasury...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo-section">
          <div className="logo-icon">🔐</div>
          <div className="logo-text">
            <h1>Confidential DAO Treasury</h1>
            <p>FHE Protected Asset Management</p>
          </div>
        </div>
        
        <div className="header-controls">
          <div className="search-bar">
            <input 
              type="text" 
              placeholder="Search treasuries..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          
          <div className="header-actions">
            <button 
              onClick={handleCheckAvailability}
              className="availability-btn"
              title="Check system availability"
            >
              Check FHE
            </button>
            
            <button 
              onClick={handleCreateClick} 
              className={`create-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
              title={!isConnected ? "Connect wallet to create" : !isInitialized ? "FHEVM initializing" : ""}
            >
              + New Treasury
            </button>
            
            <div className="wallet-connect-wrapper">
              <ConnectButton accountStatus="address" chainStatus="icon" showBalance={true}/>
            </div>
          </div>
        </div>
      </header>

      <div className="main-content">
        <aside className="sidebar">
          <div className="sidebar-section">
            <h3>FHE Process</h3>
            <div className="fhe-step">
              <div className="step-number">1</div>
              <div className="step-content">
                <h4>Encrypt</h4>
                <p>Data encrypted client-side with FHE</p>
              </div>
            </div>
            <div className="fhe-step">
              <div className="step-number">2</div>
              <div className="step-content">
                <h4>Store</h4>
                <p>Encrypted data stored on-chain</p>
              </div>
            </div>
            <div className="fhe-step">
              <div className="step-number">3</div>
              <div className="step-content">
                <h4>Compute</h4>
                <p>Homomorphic operations performed</p>
              </div>
            </div>
            <div className="fhe-step">
              <div className="step-number">4</div>
              <div className="step-content">
                <h4>Decrypt</h4>
                <p>Data decrypted client-side</p>
              </div>
            </div>
          </div>

          <div className="sidebar-section">
            <h3>Recent Activity</h3>
            <div className="activity-list">
              {userHistory.slice(0, 5).map((entry, index) => (
                <div key={index} className="activity-item">
                  <div className="activity-time">{new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
                  <div className="activity-details">
                    <strong>{entry.action}</strong>
                    <p>{entry.details}</p>
                  </div>
                </div>
              ))}
              {userHistory.length === 0 && (
                <p className="empty-state">No activity yet</p>
              )}
            </div>
          </div>
        </aside>

        <main className="dashboard">
          <div className="dashboard-header">
            <h2>DAO Treasury Dashboard</h2>
            <button onClick={loadData} className="refresh-btn" disabled={isRefreshing}>
              {isRefreshing ? "Refreshing..." : "Refresh Data"}
            </button>
          </div>

          <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-icon">💰</div>
              <div className="stat-content">
                <h3>Total Value</h3>
                <div className="stat-value">${stats.totalValue.toLocaleString()}</div>
                <div className="stat-label">FHE Protected</div>
              </div>
            </div>
            
            <div className="stat-card">
              <div className="stat-icon">✅</div>
              <div className="stat-content">
                <h3>Verified</h3>
                <div className="stat-value">{stats.verifiedCount}</div>
                <div className="stat-label">On-chain Verified</div>
              </div>
            </div>
            
            <div className="stat-card">
              <div className="stat-icon">📈</div>
              <div className="stat-content">
                <h3>Recent</h3>
                <div className="stat-value">{stats.recentActivity}</div>
                <div className="stat-label">Last 24h</div>
              </div>
            </div>
            
            <div className="stat-card">
              <div className="stat-icon">📊</div>
              <div className="stat-content">
                <h3>Avg Size</h3>
                <div className="stat-value">${stats.avgSize.toLocaleString()}</div>
                <div className="stat-label">Per Treasury</div>
              </div>
            </div>
          </div>

          <div className="treasuries-section">
            <div className="section-header">
              <h3>DAO Treasuries</h3>
              <div className="section-controls">
                <span className="count-badge">{filteredTreasuries.length} items</span>
              </div>
            </div>

            {filteredTreasuries.length === 0 ? (
              <div className="empty-treasuries">
                <div className="empty-icon">🔐</div>
                <p>No treasuries found</p>
                <button 
                  className={`create-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
                  onClick={handleCreateClick}
                >
                  {!isConnected ? "Connect Wallet to Create" : "Create First Treasury"}
                </button>
              </div>
            ) : (
              <div className="treasuries-grid">
                {filteredTreasuries.map((treasury) => (
                  <div 
                    className={`treasury-card ${treasury.isVerified ? 'verified' : ''}`}
                    key={treasury.id}
                    onClick={() => setSelectedTreasury(treasury)}
                  >
                    <div className="card-header">
                      <div className="card-title">{treasury.name}</div>
                      <div className={`status-badge ${treasury.isVerified ? 'verified' : 'pending'}`}>
                        {treasury.isVerified ? '✅ Verified' : '🔒 Encrypted'}
                      </div>
                    </div>
                    
                    <div className="card-content">
                      <p className="card-description">{treasury.description}</p>
                      
                      <div className="card-details">
                        <div className="detail-item">
                          <span>Created</span>
                          <strong>{new Date(treasury.timestamp * 1000).toLocaleDateString()}</strong>
                        </div>
                        <div className="detail-item">
                          <span>Creator</span>
                          <strong>{treasury.creator.substring(0, 6)}...{treasury.creator.substring(38)}</strong>
                        </div>
                      </div>
                      
                      {treasury.isVerified && treasury.decryptedValue && (
                        <div className="decrypted-value">
                          <span>Balance:</span>
                          <strong>${treasury.decryptedValue.toLocaleString()}</strong>
                        </div>
                      )}
                    </div>
                    
                    <div className="card-actions">
                      {!isConnected ? (
                        <button className="decrypt-btn disabled" disabled>
                          Connect to Decrypt
                        </button>
                      ) : (
                        <button 
                          className={`decrypt-btn ${treasury.isVerified ? 'verified' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDecryptClick(treasury.id);
                          }}
                          disabled={isDecrypting || fheIsDecrypting}
                        >
                          {treasury.isVerified ? 'Verified' : 'Decrypt'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </main>

        <aside className="notifications-sidebar">
          <div className="notifications-header">
            <h3>System Notifications</h3>
            <button 
              className="clear-btn"
              onClick={() => setSystemNotifications([])}
            >
              Clear All
            </button>
          </div>
          
          <div className="notifications-list">
            {systemNotifications.map((notif) => (
              <div key={notif.id} className={`notification-item ${notif.read ? 'read' : 'unread'}`}>
                <div className="notification-header">
                  <strong>{notif.title}</strong>
                  <span className="notification-time">
                    {new Date(notif.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <p>{notif.message}</p>
              </div>
            ))}
            {systemNotifications.length === 0 && (
              <p className="empty-notifications">No notifications</p>
            )}
          </div>
          
          <div className="fhe-status">
            <h4>FHE System Status</h4>
            <div className="status-indicator">
              <div className={`status-dot ${isInitialized ? 'active' : 'inactive'}`}></div>
              <span>{isInitialized ? 'FHEVM Active' : 'FHEVM Inactive'}</span>
            </div>
            <div className="status-indicator">
              <div className={`status-dot ${isConnected ? 'active' : 'inactive'}`}></div>
              <span>{isConnected ? 'Wallet Connected' : 'Wallet Disconnected'}</span>
            </div>
          </div>
        </aside>
      </div>

      {showCreateModal && (
        <div className="modal-overlay">
          <div className="create-modal">
            <div className="modal-header">
              <h2>Create New Treasury</h2>
              <button onClick={() => setShowCreateModal(false)} className="close-modal">&times;</button>
            </div>
            
            <div className="modal-body">
              <div className="fhe-notice">
                <strong>FHE 🔐 Encryption Notice</strong>
                <p>Treasury balance will be encrypted with Zama FHE (Integer values only)</p>
              </div>
              
              <div className="form-group">
                <label>Treasury Name *</label>
                <input 
                  type="text" 
                  value={newTreasuryData.name} 
                  onChange={(e) => setNewTreasuryData({...newTreasuryData, name: e.target.value})} 
                  placeholder="Enter treasury name" 
                />
              </div>
              
              <div className="form-group">
                <label>Balance (Integer only) *</label>
                <input 
                  type="number" 
                  value={newTreasuryData.balance} 
                  onChange={(e) => setNewTreasuryData({...newTreasuryData, balance: e.target.value})} 
                  placeholder="Enter balance amount" 
                  step="1"
                  min="0"
                />
                <div className="input-hint">Encrypted with FHE 🔐</div>
              </div>
              
              <div className="form-group">
                <label>Description</label>
                <textarea 
                  value={newTreasuryData.description} 
                  onChange={(e) => setNewTreasuryData({...newTreasuryData, description: e.target.value})} 
                  placeholder="Enter treasury description" 
                  rows={3}
                />
              </div>
            </div>
            
            <div className="modal-footer">
              <button onClick={() => setShowCreateModal(false)} className="cancel-btn">Cancel</button>
              <button 
                onClick={createTreasury} 
                disabled={creatingTreasury || isEncrypting || !newTreasuryData.name || !newTreasuryData.balance} 
                className="submit-btn"
              >
                {creatingTreasury || isEncrypting ? "Encrypting..." : "Create Treasury"}
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedTreasury && (
        <div className="modal-overlay">
          <div className="detail-modal">
            <div className="modal-header">
              <h2>Treasury Details</h2>
              <button onClick={() => setSelectedTreasury(null)} className="close-modal">&times;</button>
            </div>
            
            <div className="modal-body">
              <div className="detail-grid">
                <div className="detail-item">
                  <span>Name</span>
                  <strong>{selectedTreasury.name}</strong>
                </div>
                <div className="detail-item">
                  <span>ID</span>
                  <strong>{selectedTreasury.id}</strong>
                </div>
                <div className="detail-item">
                  <span>Creator</span>
                  <strong>{selectedTreasury.creator}</strong>
                </div>
                <div className="detail-item">
                  <span>Created</span>
                  <strong>{new Date(selectedTreasury.timestamp * 1000).toLocaleString()}</strong>
                </div>
              </div>
              
              <div className="description-box">
                <h4>Description</h4>
                <p>{selectedTreasury.description}</p>
              </div>
              
              <div className="data-section">
                <h4>Balance Information</h4>
                <div className="balance-display">
                  <div className="balance-status">
                    <div className={`status-indicator ${selectedTreasury.isVerified ? 'verified' : 'encrypted'}`}>
                      {selectedTreasury.isVerified ? '✅ Verified' : '🔐 Encrypted'}
                    </div>
                    {selectedTreasury.isVerified && selectedTreasury.decryptedValue && (
                      <div className="balance-amount">
                        <span>Decrypted Balance:</span>
                        <strong>${selectedTreasury.decryptedValue.toLocaleString()}</strong>
                      </div>
                    )}
                  </div>
                  
                  {!isConnected ? (
                    <button className="decrypt-btn disabled" disabled>
                      Connect Wallet to Decrypt
                    </button>
                  ) : !isInitialized ? (
                    <button className="decrypt-btn disabled" disabled>
                      FHEVM Initializing...
                    </button>
                  ) : (
                    <button 
                      className={`decrypt-btn ${selectedTreasury.isVerified ? 'verified' : ''}`}
                      onClick={() => handleDecryptClick(selectedTreasury.id)}
                      disabled={isDecrypting || fheIsDecrypting}
                    >
                      {isDecrypting || fheIsDecrypting ? 'Decrypting...' : 
                       selectedTreasury.isVerified ? 'Already Verified' : 'Decrypt Balance'}
                    </button>
                  )}
                </div>
              </div>
            </div>
            
            <div className="modal-footer">
              <button onClick={() => setSelectedTreasury(null)} className="close-btn">Close</button>
            </div>
          </div>
        </div>
      )}

      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;