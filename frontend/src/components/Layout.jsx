import { useContext, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import axios from 'axios';
import { canAccess } from '../utils/permissions';

const nav = [
  {
    label: 'Dashboard', to: '/dashboard', active: true,
    icon: <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor"><rect x="3" y="3" width="7" height="7" rx="1" strokeWidth="2"/><rect x="14" y="3" width="7" height="7" rx="1" strokeWidth="2"/><rect x="3" y="14" width="7" height="7" rx="1" strokeWidth="2"/><rect x="14" y="14" width="7" height="7" rx="1" strokeWidth="2"/></svg>
  },
  {
    label: 'Inventory', to: '/inventory', active: true,
    icon: <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"/></svg>
  },
  {
    label: 'Sales', to: '/sales', active: true,
    icon: <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"/></svg>
  },
  {
    label: 'Forecasting', to: '/forecasting', active: true,
    icon: <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z"/></svg>
  },
  {
    label: 'Recommendations', to: '/recommendations', active: true,
    icon: <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z"/></svg>
  },
  {
    label: 'Reports', to: '/reports', active: true,
    icon: <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
  },
  {
    label: 'Users', to: '/users', active: true,
    icon: <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"/></svg>
  },
  // {
  //   label: 'Settings', to: null, active: false,
  //   icon: <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/></svg>
  // },
];

const Layout = ({ children }) => {
  const { user, setUser, token, logout } = useContext(AuthContext);
  const location = useLocation();
  const navigate = useNavigate();
  const fileInputRef = useRef(null);
  const [uploading, setUploading] = useState(false);

  const handleLogout = async () => {
    const result = await logout();
    if (result.success) navigate('/login', { replace: true });
    else alert(result.message);
  };

  const handleAvatarClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    try {
      setUploading(true);
      const fd = new FormData();
      fd.append('image', file);
      
      const res = await axios.post('http://localhost:5000/api/auth/profile-image', fd, {
        headers: { Authorization: `Bearer ${token}` }
      });
      
      const updatedUser = { ...user, image_url: res.data.imageUrl };
      setUser(updatedUser);
      localStorage.setItem('user', JSON.stringify(updatedUser));
    } catch (err) {
      console.error('Failed to upload profile image:', err);
      alert('Failed to upload profile image');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="app-layout" style={{ display: 'flex', minHeight: '100vh', background: '#f4f7f7', fontFamily: 'Inter, sans-serif' }}>
      {/* ── Sidebar ── */}
      <aside className="app-sidebar" style={{ width: '210px', minWidth: '210px', background: 'white', borderRight: '1px solid #dce5e4', display: 'flex', flexDirection: 'column', position: 'fixed', top: 0, bottom: 0, left: 0, zIndex: 30, overflowY: 'auto' }}>

        {/* Logo */}
        <div style={{ padding: '24px 20px 20px', borderBottom: '1px solid #e8eeed' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: 'linear-gradient(135deg, #0f766e, #134e4a)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="white" strokeWidth="2.5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z"/>
              </svg>
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: '0.95rem', color: '#172b2a', lineHeight: 1.2 }}>RetailAI Pro</div>
              <div style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 500 }}>Enterprise Forecast</div>
            </div>
          </div>
        </div>

        {/* Nav Links */}
        <nav style={{ flex: 1, padding: '16px 12px' }}>
          {nav.filter(item => !item.to || canAccess(user?.role, item.to)).map(item => {
            const isActive = item.to && location.pathname === item.to;
            return (
              <div key={item.label} style={{ marginBottom: '2px' }}>
                {item.to ? (
                  <Link to={item.to} style={{
                    display: 'flex', alignItems: 'center', gap: '10px',
                    padding: '9px 12px', borderRadius: '8px',
                    textDecoration: 'none', fontWeight: isActive ? 600 : 500,
                    fontSize: '0.875rem', transition: 'all 0.15s',
                    background: isActive ? '#ccfbf1' : 'transparent',
                    color: isActive ? '#0f766e' : '#475569',
                  }}>
                    <span style={{ color: isActive ? '#0f766e' : '#64748b', display: 'flex' }}>{item.icon}</span>
                    {item.label}
                  </Link>
                ) : (
                  <div style={{
                    display: 'flex', alignItems: 'center', gap: '10px',
                    padding: '9px 12px', borderRadius: '8px',
                    fontWeight: 500, fontSize: '0.875rem', color: '#64748b',
                    cursor: 'not-allowed', userSelect: 'none',
                  }}
                    title="Coming soon"
                  >
                    <span style={{ color: '#cbd5e1', display: 'flex' }}>{item.icon}</span>
                    {item.label}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* User + Logout */}
        <div style={{ padding: '16px', borderTop: '1px solid #e8eeed' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
            <div 
              onClick={handleAvatarClick}
              style={{ position: 'relative', cursor: 'pointer', opacity: uploading ? 0.5 : 1 }}
              title="Click to change profile picture"
            >
              {user?.image_url ? (
                <img src={user.image_url} alt="User" style={{ width: '36px', height: '36px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0, border: '1px solid #dce5e4' }} />
              ) : (
                <div style={{ width: '36px', height: '36px', borderRadius: '50%', background: 'linear-gradient(135deg, #0f766e, #115e59)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontWeight: 700, fontSize: '0.9rem', flexShrink: 0 }}>
                  {(user?.username || 'U')[0].toUpperCase()}
                </div>
              )}
              {uploading && (
                <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <div style={{ width: '16px', height: '16px', border: '2px solid rgba(255,255,255,0.5)', borderTopColor: 'white', borderRadius: '50%', animation: 'spin 1s linear infinite' }}></div>
                </div>
              )}
            </div>
            <input 
              type="file" 
              ref={fileInputRef} 
              style={{ display: 'none' }} 
              accept="image/*" 
              onChange={handleFileChange}
            />
            <div style={{ overflow: 'hidden' }}>
              <div style={{ fontWeight: 600, fontSize: '0.825rem', color: '#172b2a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user?.username || 'User'}</div>
              <div style={{ fontSize: '0.72rem', color: '#64748b' }}>{user?.role}</div>
            </div>
          </div>
          <button onClick={handleLogout}
            style={{ width: '100%', padding: '7px 12px', borderRadius: '8px', border: '1px solid #dce5e4', background: 'white', color: '#475569', fontSize: '0.8rem', fontWeight: 500, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', transition: 'all 0.15s' }}
            onMouseOver={e => { e.currentTarget.style.background = '#f0fdfa'; e.currentTarget.style.color = '#0f766e'; }}
            onMouseOut={e => { e.currentTarget.style.background = 'white'; e.currentTarget.style.color = '#475569'; }}
          >
            <svg width="14" height="14" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"/></svg>
            Sign Out
          </button>
        </div>
      </aside>

      {/* ── Main Content ── */}
      <div className="app-main" style={{ flex: 1, minWidth: 0, marginLeft: '210px', minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
        {children}
      </div>
    </div>
  );
};

export default Layout;
