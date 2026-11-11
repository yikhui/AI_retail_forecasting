// Role-based access shown in the UI. The API enforces the same rules in backend/routes.
export const ROLES = ['Admin', 'Store Manager'];
export const ROUTE_ROLES = {
  '/dashboard': ROLES, '/inventory': ROLES, '/sales': ROLES, '/forecasting': ROLES,
  '/reports': ROLES, '/users': ['Admin'],
  '/model-analytics': ROLES,
};
export const canAccess = (role, path) => (ROUTE_ROLES[path] || []).includes(role);

export const CAPABILITIES = [
  ['Dashboard', 'View widgets and charts', ROLES],
  ['Inventory', 'View, add, edit and import products', ROLES],
  ['Inventory', 'Delete products', ['Admin']],
  ['Sales', 'Upload and view sales history', ROLES],
  ['Forecating', 'Generate and view forecasts', ROLES],
  ['AI Model Analytics', 'Train XGBoost, Random Forest and Prophet', ['Admin']],
  ['Forecating', 'View reorder recommendations', ROLES],
  ['Reports', 'Generate and export reports', ROLES],
  ['Users', 'Manage users, roles and account status', ['Admin']],
];
