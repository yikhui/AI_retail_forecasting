import { createContext, useState, useEffect, useCallback } from "react";
import axios from "axios";
// eslint-disable-next-line react-refresh/only-export-components
export const AuthContext = createContext();
const API = "http://localhost:5000/api/auth";
export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => localStorage.getItem("token"));
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState("");
  const [expiresAt, setExpiresAt] = useState(null);
  const clearSession = useCallback(() => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    setToken(null);
    setUser(null);
    setExpiresAt(null);
  }, []);
  useEffect(() => {
    const interceptor = axios.interceptors.response.use(
      (r) => r,
      (error) => {
        if (
          error.response?.status === 401 &&
          token &&
          error.config?.headers?.Authorization === "Bearer " + token
        )
          clearSession();
        return Promise.reject(error);
      },
    );
    return () => axios.interceptors.response.eject(interceptor);
  }, [token, clearSession]);
  useEffect(() => {
    let active = true;
    if (!token) return;
    axios
      .get(API + "/me", {
        headers: { Authorization: "Bearer " + token },
        timeout: 10000,
      })
      .then(({ data }) => {
        if (!active) return;
        setUser(data.user);
        setExpiresAt(data.expiresAt);
        setSessionError("");
        setLoading(false);
      })
      .catch((error) => {
        if (!active) return;
        if (error.response?.status === 401) clearSession();
        else
          setSessionError(
            "Unable to verify your session. Check your connection and reload to retry.",
          );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, clearSession]);
  useEffect(() => {
    if (!expiresAt) return;
    const timer = setTimeout(
      clearSession,
      Math.max(0, new Date(expiresAt).getTime() - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [expiresAt, clearSession]);
  useEffect(() => {
    const sync = (event) => {
      if (event.key !== "token") return;
      setUser(null);
      setExpiresAt(null);
      setSessionError("");
      setLoading(!!event.newValue);
      setToken(event.newValue);
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const login = async (username, password) => {
    try {
      const { data } = await axios.post(
        API + "/login",
        { username, password },
        { timeout: 10000 },
      );
      localStorage.setItem("token", data.token);
      localStorage.removeItem("user");
      setToken(data.token);
      setUser(data.user);
      setExpiresAt(data.expiresAt);
      setSessionError("");
      setLoading(false);
      return { success: true };
    } catch (error) {
      return {
        success: false,
        message:
          error.response?.data?.message ||
          "Login failed. Please check your connection and credentials.",
      };
    }
  };
  const logout = async () => {
    try {
      if (token)
        await axios.post(
          API + "/logout",
          {},
          { headers: { Authorization: "Bearer " + token }, timeout: 10000 },
        );
      clearSession();
      setSessionError("");
      return { success: true };
    } catch (error) {
      if (error.response?.status === 401) {
        clearSession();
        return { success: true };
      }
      return {
        success: false,
        message: "Unable to log out. Check your connection and try again.",
      };
    }
  };
  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,
        token,
        login,
        logout,
        loading: loading && !!token,
        sessionError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
