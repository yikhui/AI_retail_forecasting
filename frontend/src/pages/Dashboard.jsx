import React, { useContext, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthContext } from '../context/AuthContext';
import Layout from '../components/Layout';
import axios from 'axios';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  BarChart, Bar, Legend
} from 'recharts';

const salesTrendData = [
  { month: 'Jan', value: 5000 },
  { month: 'Feb', value: 18000 },
  { month: 'Mar', value: 32000 },
  { month: 'Apr', value: 55000 },
  { month: 'May', value: 82000 },
  { month: 'Jun (Proj)', value: 98000 },
];

const forecastData = [
  { week: 'Week 1', Forecast: 6000, Actual: 7200 },
  { week: 'Week 2', Forecast: 8000, Actual: 6500 },
  { week: 'Week 3', Forecast: 5500, Actual: 7800 },
  { week: 'Week 4', Forecast: 7000, Actual: 9000 },
];

const StatCard = ({ label, value, sub, subColor, icon, iconBg }) => (
  <div style={{ background: 'white', borderRadius: '12px', padding: '22px 24px', border: '1px solid #e8eaf0', flex: 1, minWidth: 0 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
      <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#8d9ab5', textTransform: 'uppercase', letterSpacing: '0.07em' }}>{label}</div>
      <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: iconBg, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{icon}</div>
    </div>
    <div style={{ fontSize: '2rem', fontWeight: 800, color: '#1a1a2e', lineHeight: 1.1, marginBottom: '8px' }}>{value}</div>
    <div style={{ fontSize: '0.78rem', color: subColor || '#22c55e', fontWeight: 500 }}>{sub}</div>
  </div>
);

const Dashboard = () => {
  const { token, user } = useContext(AuthContext);
  const [lowStockItems, setLowStockItems] = useState([]);
  const [totalProducts, setTotalProducts] = useState(0);

  useEffect(() => {
    if (!token) return;
    axios.get('http://localhost:5000/api/products', {
      headers: { Authorization: `Bearer ${token}` },
      params: { limit: 100 }
    }).then(res => {
      const all = res.data.data || [];
      setTotalProducts(res.data.pagination?.total || all.length);
      setLowStockItems(all.filter(p => Number(p.current_stock) < Number(p.minimum_stock)));
    }).catch(() => {});
  }, [token]);

  return (
    <Layout>
      {/* Top search bar */}
      <div style={{ background: 'white', borderBottom: '1px solid #e8eaf0', padding: '12px 32px', display: 'flex', alignItems: 'center', gap: '16px', position: 'sticky', top: 0, zIndex: 20 }}>
        <div style={{ flex: 1, maxWidth: '420px', position: 'relative' }}>
          <svg style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#b0bac9' }} width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
          <input placeholder="Search inventory, sales, or reports..." style={{ width: '100%', padding: '9px 12px 9px 38px', border: '1px solid #e8eaf0', borderRadius: '8px', fontSize: '0.85rem', background: '#f8f9fc', outline: 'none', boxSizing: 'border-box', color: '#5a6480' }} />
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '16px' }}>
          <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8d9ab5', display: 'flex', padding: '4px' }}>
            <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"/></svg>
          </button>
          <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8d9ab5', display: 'flex', padding: '4px' }}>
            <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"/></svg>
          </button>
        </div>
      </div>

      <div style={{ padding: '32px', flex: 1 }}>
        {/* Page header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '28px' }}>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 800, color: '#1a1a2e' }}>Executive Overview</h1>
            <p style={{ margin: '4px 0 0', color: '#8d9ab5', fontSize: '0.875rem' }}>Real-time supply chain and sales performance.</p>
          </div>
          <div style={{ display: 'flex', gap: '10px' }}>
            <button style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '9px 16px', border: '1px solid #e8eaf0', borderRadius: '8px', background: 'white', color: '#5a6480', fontSize: '0.85rem', fontWeight: 500, cursor: 'pointer' }}>
              <svg width="14" height="14" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
              Last 30 Days
            </button>
            <button style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '9px 18px', border: 'none', borderRadius: '8px', background: '#4361ee', color: 'white', fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer', boxShadow: '0 4px 12px rgba(67,97,238,0.3)' }}>
              Generate Report
            </button>
          </div>
        </div>

        {/* Stat Cards */}
        <div style={{ display: 'flex', gap: '16px', marginBottom: '24px' }}>
          <StatCard
            label="Total Products"
            value={totalProducts.toLocaleString()}
            sub="↑ +8 this week"
            subColor="#22c55e"
            iconBg="#eef0fd"
            icon={<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#4361ee" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"/></svg>}
          />
          <StatCard
            label="Inventory Value"
            value="—"
            sub="Available in Module 3"
            subColor="#b0bac9"
            iconBg="#ecfdf5"
            icon={<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>}
          />
          <StatCard
            label="Today's Sales"
            value="—"
            sub="Available in Module 3"
            subColor="#b0bac9"
            iconBg="#fff7ed"
            icon={<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f97316" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z"/></svg>}
          />
          <StatCard
            label="Monthly Revenue"
            value="—"
            sub="Available in Module 3"
            subColor="#b0bac9"
            iconBg="#fef3c7"
            icon={<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z"/></svg>}
          />
        </div>

        {/* Charts Row */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: '20px', marginBottom: '24px' }}>
          {/* Sales Trend */}
          <div style={{ background: 'white', borderRadius: '12px', padding: '24px', border: '1px solid #e8eaf0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '4px' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: '1rem', color: '#1a1a2e' }}>Sales Trend & Forecast</div>
                <div style={{ fontSize: '0.78rem', color: '#b0bac9', marginTop: '2px' }}>Historical data with AI projection</div>
              </div>
              <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#b0bac9', fontSize: '1.2rem', letterSpacing: '2px' }}>···</button>
            </div>
            <div style={{ marginTop: '16px', height: '220px' }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={salesTrendData} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f5" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#b0bac9' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#b0bac9' }} axisLine={false} tickLine={false} tickFormatter={v => `$${v / 1000}k`} />
                  <Tooltip formatter={v => [`$${v.toLocaleString()}`, 'Revenue']} contentStyle={{ borderRadius: '8px', border: '1px solid #e8eaf0', boxShadow: '0 4px 12px rgba(0,0,0,0.08)' }} />
                  <Line type="monotone" dataKey="value" stroke="#4361ee" strokeWidth={3} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Low Stock Alerts */}
          <div style={{ background: 'white', borderRadius: '12px', padding: '24px', border: '1px solid #e8eaf0', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
              <div style={{ fontWeight: 700, fontSize: '1rem', color: '#1a1a2e' }}>Low Stock Alerts</div>
              {lowStockItems.length > 0 && (
                <span style={{ background: '#fee2e2', color: '#dc2626', borderRadius: '999px', padding: '2px 10px', fontSize: '0.72rem', fontWeight: 700 }}>
                  {lowStockItems.length} Critical
                </span>
              )}
            </div>
            <div style={{ fontSize: '0.78rem', color: '#b0bac9', marginBottom: '16px' }}>Requires immediate action</div>
            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {lowStockItems.length === 0 ? (
                <div style={{ color: '#b0bac9', fontSize: '0.85rem', textAlign: 'center', marginTop: '24px' }}>All items are sufficiently stocked.</div>
              ) : (
                lowStockItems.slice(0, 4).map(item => (
                  <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', padding: '10px 0', borderBottom: '1px solid #f5f5f9' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                      <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#ef4444', marginTop: '4px', flexShrink: 0 }}></div>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '0.85rem', color: '#1a1a2e' }}>{item.product_name}</div>
                        <div style={{ fontSize: '0.75rem', color: '#b0bac9' }}>SKU-{String(item.id).padStart(5, '0')}</div>
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: '0.8rem', color: '#ef4444' }}>{item.current_stock} left</div>
                      <div style={{ fontSize: '0.7rem', color: '#b0bac9' }}>Min: {item.minimum_stock}</div>
                    </div>
                  </div>
                ))
              )}
            </div>
            <Link to="/inventory" style={{ display: 'block', textAlign: 'center', padding: '10px', border: '1px solid #e8eaf0', borderRadius: '8px', fontSize: '0.82rem', fontWeight: 600, color: '#5a6480', textDecoration: 'none', marginTop: '12px', transition: 'all 0.15s' }}
              onMouseOver={e => { e.currentTarget.style.background = '#f7f8ff'; e.currentTarget.style.color = '#4361ee'; }}
              onMouseOut={e => { e.currentTarget.style.background = 'white'; e.currentTarget.style.color = '#5a6480'; }}
            >
              View Full Inventory
            </Link>
          </div>
        </div>

        {/* Forecast vs Actual */}
        <div style={{ background: 'white', borderRadius: '12px', padding: '24px', border: '1px solid #e8eaf0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <div style={{ fontWeight: 700, fontSize: '1rem', color: '#1a1a2e' }}>Forecast vs Actual Sales (Q2)</div>
            <div style={{ display: 'flex', gap: '16px', fontSize: '0.78rem', color: '#8d9ab5' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}><span style={{ width: '10px', height: '10px', borderRadius: '2px', background: '#d1d5db', display: 'inline-block' }}></span> Forecast</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}><span style={{ width: '10px', height: '10px', borderRadius: '2px', background: '#4361ee', display: 'inline-block' }}></span> Actual</span>
            </div>
          </div>
          <div style={{ height: '220px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={forecastData} margin={{ top: 5, right: 10, left: 0, bottom: 5 }} barGap={4}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f5" vertical={false} />
                <XAxis dataKey="week" tick={{ fontSize: 11, fill: '#b0bac9' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#b0bac9' }} axisLine={false} tickLine={false} tickFormatter={v => `${v / 1000}k`} />
                <Tooltip contentStyle={{ borderRadius: '8px', border: '1px solid #e8eaf0', boxShadow: '0 4px 12px rgba(0,0,0,0.08)' }} />
                <Bar dataKey="Forecast" fill="#d1d5db" radius={[4, 4, 0, 0]} maxBarSize={32} />
                <Bar dataKey="Actual" fill="#4361ee" radius={[4, 4, 0, 0]} maxBarSize={32} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </Layout>
  );
};

export default Dashboard;
