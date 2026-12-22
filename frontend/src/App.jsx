
import { useState, useEffect, useRef } from "react";
import ReactMarkdown from "react-markdown";
import {
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut
} from "firebase/auth";
import { auth } from "./firebase";
import "./App.css";

const API_URL = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

function loadHistory() {
  try {
    return JSON.parse(localStorage.getItem("bizchat_history")) || [];
  } catch {
    return [];
  }
}

async function readResponse(response) {
  const text = await response.text();

  if (!text) return {};

  try {
    return JSON.parse(text);
  } catch {
    return { detail: text };
  }
}

function App() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authMode, setAuthMode] = useState("signin");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [history, setHistory] = useState(loadHistory);
  const [activeChatId, setActiveChatId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);

  const [activeSection, setActiveSection] = useState("dashboard");
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [documentsLoading, setDocumentsLoading] = useState(false);
  const [uploadError, setUploadError] = useState("");

  const [analytics, setAnalytics] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState("");

  const [comparisonDocumentA, setComparisonDocumentA] = useState("");
  const [comparisonDocumentB, setComparisonDocumentB] = useState("");
  const [comparisonResult, setComparisonResult] = useState(null);
  const [comparisonLoading, setComparisonLoading] = useState(false);
  const [comparisonError, setComparisonError] = useState("");

  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState("");
  const [reportSuccess, setReportSuccess] = useState("");

  const messagesEndRef = useRef(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthLoading(false);
    });

    return unsubscribe;
  }, []);

  useEffect(() => {
    if (user) {
      fetchDocuments();
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      localStorage.setItem("bizchat_history", JSON.stringify(history));
    }
  }, [history, user]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  const handleAuthentication = async (e) => {
    e.preventDefault();

    if (authSubmitting) return;

    setAuthSubmitting(true);
    setAuthError("");

    try {
      if (authMode === "signup") {
        await createUserWithEmailAndPassword(
          auth,
          authEmail.trim(),
          authPassword
        );
      } else {
        await signInWithEmailAndPassword(
          auth,
          authEmail.trim(),
          authPassword
        );
      }

      setAuthPassword("");
    } catch (error) {
      const messages = {
        "auth/email-already-in-use": "This email is already registered.",
        "auth/invalid-email": "Please enter a valid email address.",
        "auth/weak-password": "Password must contain at least 6 characters.",
        "auth/invalid-credential": "Incorrect email or password.",
        "auth/user-not-found": "No account found with this email.",
        "auth/wrong-password": "Incorrect password.",
        "auth/too-many-requests": "Too many attempts. Please try again later.",
        "auth/network-request-failed": "Network error. Check your internet connection."
      };

      setAuthError(messages[error.code] || error.message);
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);

      setMessages([]);
      setActiveChatId(null);
      setDocuments([]);
      setSelectedFiles([]);
      setAnalytics(null);
      setComparisonResult(null);
      setComparisonDocumentA("");
      setComparisonDocumentB("");
      setActiveSection("dashboard");
      setQuestion("");
    } catch (error) {
      alert(error.message);
    }
  };

  const apiFetch = async (url, options = {}) => {
    const currentUser = auth.currentUser;

    if (!currentUser) {
      throw new Error("Please sign in to continue.");
    }

    const token = await currentUser.getIdToken();

    return fetch(url, {
      ...options,
      headers: {
        ...options.headers,
        Authorization: `Bearer ${token}`
      }
    });
  };

  const fetchDocuments = async () => {
    if (!auth.currentUser) return;

    setDocumentsLoading(true);

    try {
      const response = await apiFetch(`${API_URL}/documents`);

      if (!response.ok) {
        const data = await readResponse(response);
        throw new Error(data.detail || "Failed to load documents");
      }

      const data = await response.json();

      if (!Array.isArray(data)) {
        throw new Error("Unexpected documents response from backend.");
      }

      setDocuments(
        data.map((doc) => ({
          id: doc.id,
          name: doc.filename,
          size: doc.size || 0,
          status: doc.status || "Completed",
          pages: doc.pages || 0,
          chunks: doc.total_chunks || 0
        }))
      );
    } catch (error) {
      console.error("Document loading error:", error);
    } finally {
      setDocumentsLoading(false);
    }
  };

  const deleteDocument = async (id, name) => {
    const confirmed = window.confirm(
      `Are you sure you want to delete "${name}"?`
    );

    if (!confirmed || deletingId !== null) return;

    setDeletingId(id);

    try {
      const response = await apiFetch(`${API_URL}/documents/${id}`, {
        method: "DELETE"
      });

      const data = await readResponse(response);

      if (!response.ok) {
        throw new Error(data.detail || "Document deletion failed");
      }

      setDocuments((prev) => prev.filter((doc) => doc.id !== id));
      alert("Document deleted successfully!");
    } catch (error) {
      alert(error.message);
    } finally {
      setDeletingId(null);
    }
  };

  const startNewChat = () => {
    setActiveChatId(null);
    setMessages([]);
    setQuestion("");
    setActiveSection("chat");
  };

  const openChat = (chat) => {
    setActiveChatId(chat.id);
    setMessages(chat.messages || []);
    setActiveSection("chat");
  };

  const deleteChat = (id) => {
    setHistory((prev) => prev.filter((chat) => chat.id !== id));

    if (activeChatId === id) {
      setActiveChatId(null);
      setMessages([]);
    }
  };

  const sendMessage = async () => {
    if (!question.trim() || loading) return;

    const userQuestion = question.trim();
    const chatId = activeChatId || Date.now().toString();

    const userMessage = {
      text: userQuestion,
      sender: "user"
    };

    setActiveChatId(chatId);
    setMessages((prev) => [...prev, userMessage]);
    setQuestion("");
    setLoading(true);

    setHistory((prev) => {
      const existing = prev.find((chat) => chat.id === chatId);

      if (existing) {
        return prev.map((chat) =>
          chat.id === chatId
            ? { ...chat, messages: [...chat.messages, userMessage] }
            : chat
        );
      }

      return [
        {
          id: chatId,
          title: userQuestion.slice(0, 35),
          messages: [userMessage]
        },
        ...prev
      ];
    });

    try {
      const response = await apiFetch(`${API_URL}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: userQuestion })
      });

      const data = await readResponse(response);

      if (!response.ok) {
        throw new Error(data.detail || "Something went wrong");
      }

      const aiMessage = {
        text: data.answer || "No answer was returned.",
        sender: "assistant"
      };

      setMessages((prev) => [...prev, aiMessage]);

      setHistory((prev) =>
        prev.map((chat) =>
          chat.id === chatId
            ? { ...chat, messages: [...chat.messages, aiMessage] }
            : chat
        )
      );
    } catch (error) {
      const errorMessage = {
        text: "Error: " + error.message,
        sender: "assistant"
      };

      setMessages((prev) => [...prev, errorMessage]);

      setHistory((prev) =>
        prev.map((chat) =>
          chat.id === chatId
            ? { ...chat, messages: [...chat.messages, errorMessage] }
            : chat
        )
      );
    } finally {
      setLoading(false);
    }
  };

  const addFiles = (files) => {
    const fileList = Array.from(files);

    const pdfs = fileList.filter(
      (file) =>
        file.type === "application/pdf" ||
        file.name.toLowerCase().endsWith(".pdf")
    );

    if (pdfs.length !== fileList.length) {
      alert("Only PDF files are supported.");
    }

    setSelectedFiles((prev) => [
      ...prev,
      ...pdfs.filter(
        (file) =>
          !prev.some(
            (existing) =>
              existing.name === file.name &&
              existing.size === file.size
          )
      )
    ]);
  };

  const uploadDocuments = async () => {
    if (!selectedFiles.length || uploading) return;

    setUploading(true);
    setUploadError("");

    const filesToUpload = [...selectedFiles];
    setSelectedFiles([]);

    const failedFiles = [];

    for (const file of filesToUpload) {
      const temporaryId =
        `upload-${Date.now()}-${Math.random().toString(36).slice(2)}`;

      setDocuments((prev) => [
        {
          id: temporaryId,
          name: file.name,
          size: file.size,
          status: "Uploading",
          pages: 0,
          chunks: 0
        },
        ...prev
      ]);

      try {
        const formData = new FormData();
        formData.append("file", file);

        const response = await apiFetch(`${API_URL}/upload`, {
          method: "POST",
          body: formData
        });

        const data = await readResponse(response);

        if (!response.ok) {
          throw new Error(
            typeof data.detail === "string"
              ? data.detail
              : JSON.stringify(data.detail || data)
          );
        }

        await fetchDocuments();
      } catch (error) {
        console.error("PDF Upload Failed:", error);

        failedFiles.push(`${file.name}: ${error.message}`);

        setDocuments((prev) =>
          prev.map((doc) =>
            doc.id === temporaryId
              ? {
                  ...doc,
                  status: "Failed",
                  error: error.message
                }
              : doc
          )
        );
      }
    }

    if (failedFiles.length > 0) {
      setUploadError(failedFiles.join("\n"));
    }

    setUploading(false);
    await fetchDocuments();
  };

  const removeSelectedFile = (index) => {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const completed = documents.filter(
    (doc) => doc.status === "Completed"
  ).length;

  const totalPages = documents.reduce(
    (sum, doc) => sum + (Number(doc.pages) || 0),
    0
  );

  const totalChunks = documents.reduce(
    (sum, doc) => sum + (Number(doc.chunks) || 0),
    0
  );

  const fetchAnalytics = async () => {
    if (analyticsLoading || !auth.currentUser) return;

    setAnalyticsLoading(true);
    setAnalyticsError("");

    try {
      const response = await apiFetch(`${API_URL}/analytics`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({})
      });

      const data = await readResponse(response);

      if (!response.ok) {
        throw new Error(data.detail || "Unable to load analytics");
      }

      setAnalytics(data);
    } catch (error) {
      console.error("Analytics loading error:", error);
      setAnalyticsError(error.message || "Unable to load analytics.");
    } finally {
      setAnalyticsLoading(false);
    }
  };

  useEffect(() => {
    if (user && activeSection === "analytics") {
      fetchAnalytics();
    }
  }, [activeSection, user]);

  const formatCurrency = (value) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: analytics?.currency || "INR",
      maximumFractionDigits: 0
    }).format(Number(value) || 0);

  const compareDocuments = async () => {
    if (!comparisonDocumentA || !comparisonDocumentB) {
      setComparisonError("Please select two documents to compare.");
      return;
    }

    if (comparisonDocumentA === comparisonDocumentB) {
      setComparisonError("Please select two different documents.");
      return;
    }

    if (comparisonLoading) return;

    setComparisonLoading(true);
    setComparisonError("");
    setComparisonResult(null);

    try {
      const response = await apiFetch(`${API_URL}/compare`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selected_document_ids: [
            comparisonDocumentA,
            comparisonDocumentB
          ]
        })
      });

      const data = await readResponse(response);

      if (!response.ok) {
        throw new Error(data.detail || "Document comparison failed.");
      }

      setComparisonResult(data);
    } catch (error) {
      console.error("Document comparison error:", error);
      setComparisonError(error.message || "Unable to compare documents.");
    } finally {
      setComparisonLoading(false);
    }
  };

  const formatOptionalCurrency = (value) =>
    value === null || value === undefined
      ? "Not available"
      : formatCurrency(value);

  const formatOptionalPercent = (value) =>
    value === null || value === undefined
      ? "Not available"
      : `${Number(value).toFixed(2)}%`;

  const renderComparisonList = (
    items,
    valueKeys = ["sales", "value", "amount", "percentage"]
  ) => {
    if (!Array.isArray(items) || items.length === 0) {
      return (
        <p className="comparison-muted">
          No supported details found in this report.
        </p>
      );
    }

    return (
      <div className="comparison-detail-list">
        {items.map((item, index) => {
          if (typeof item === "string") {
            return (
              <div className="comparison-detail-row" key={index}>
                {item}
              </div>
            );
          }

          if (!item || typeof item !== "object") return null;

          const label =
            item.period ||
            item.category ||
            item.region ||
            item.name ||
            item.label ||
            `Item ${index + 1}`;

          const valueKey = valueKeys.find(
            (key) => item[key] !== undefined && item[key] !== null
          );

          const value = valueKey ? item[valueKey] : null;

          return (
            <div className="comparison-detail-row" key={index}>
              <span>{label}</span>
              <strong>
                {value === null
                  ? "Details available"
                  : valueKey === "percentage"
                    ? `${value}%`
                    : formatCurrency(value)}
              </strong>
            </div>
          );
        })}
      </div>
    );
  };

  const generateReport = async () => {
    if (reportLoading) return;

    setReportLoading(true);
    setReportError("");
    setReportSuccess("");

    const selectedIds = documents
      .filter((doc) => doc.status === "Completed")
      .map((doc) => doc.id);

    if (selectedIds.length === 0) {
      setReportError("Please upload at least one completed PDF document.");
      setReportLoading(false);
      return;
    }

    try {
      const response = await apiFetch(`${API_URL}/reports/generate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          selected_document_ids: selectedIds
        })
      });

      if (!response.ok) {
        const data = await readResponse(response);
        throw new Error(data.detail || "Report generation failed.");
      }

      const contentType = response.headers.get("content-type") || "";

      if (!contentType.includes("application/pdf")) {
        throw new Error("The backend did not return a PDF file.");
      }

      const blob = await response.blob();

      if (!blob.size) {
        throw new Error("The generated PDF is empty.");
      }

      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");

      link.href = url;
      link.download = "BizChat_Business_Intelligence_Report.pdf";

      document.body.appendChild(link);
      link.click();
      link.remove();

      window.setTimeout(() => {
        window.URL.revokeObjectURL(url);
      }, 1000);

      setReportSuccess(
        "Your business intelligence report was downloaded successfully."
      );
    } catch (error) {
      console.error("Report generation error:", error);
      setReportError(error.message || "Unable to generate the report.");
    } finally {
      setReportLoading(false);
    }
  };

  const navigation = [
    { id: "dashboard", icon: "▦", label: "Dashboard" },
    { id: "documents", icon: "▤", label: "My Documents" },
    { id: "chat", icon: "✧", label: "AI Chat" },
    { id: "history", icon: "◷", label: "Chat History" },
    { id: "analytics", icon: "▥", label: "Analytics" },
    { id: "comparison", icon: "⇄", label: "Document Comparison" },
    { id: "reports", icon: "▧", label: "Report Generator" }
  ];

  const sectionTitles = {
    dashboard: "Dashboard",
    documents: "My Documents",
    chat: "AI Chat Assistant",
    history: "Chat History",
    analytics: "Business Analytics",
    comparison: "Document Comparison",
    reports: "Report Generator"
  };

  if (authLoading) {
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <h2>BizChat</h2>
          <p>Checking your authentication...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <div className="brand-icon">✦</div>
          <h1>Welcome to BizChat</h1>
          <p>Chat with your business data using AI.</p>

          <div className="auth-tabs">
            <button
              type="button"
              className={authMode === "signin" ? "selected" : ""}
              onClick={() => {
                setAuthMode("signin");
                setAuthError("");
              }}
            >
              Sign In
            </button>

            <button
              type="button"
              className={authMode === "signup" ? "selected" : ""}
              onClick={() => {
                setAuthMode("signup");
                setAuthError("");
              }}
            >
              Sign Up
            </button>
          </div>

          <form onSubmit={handleAuthentication}>
            <label htmlFor="auth-email">Email Address</label>
            <input
              id="auth-email"
              type="email"
              value={authEmail}
              onChange={(e) => setAuthEmail(e.target.value)}
              placeholder="Enter your email"
              autoComplete="email"
              required
            />

            <label htmlFor="auth-password">Password</label>
            <input
              id="auth-password"
              type="password"
              value={authPassword}
              onChange={(e) => setAuthPassword(e.target.value)}
              placeholder="Enter your password"
              minLength={6}
              autoComplete={
                authMode === "signup" ? "new-password" : "current-password"
              }
              required
            />

            {authError && (
              <p className="auth-error">{authError}</p>
            )}

            <button
              type="submit"
              className="auth-submit"
              disabled={authSubmitting}
            >
              {authSubmitting
                ? "Please wait..."
                : authMode === "signin"
                  ? "Sign In"
                  : "Create Account"}
            </button>
          </form>

          <p className="auth-switch">
            {authMode === "signin"
              ? "Don't have an account?"
              : "Already have an account?"}

            <button
              type="button"
              onClick={() => {
                setAuthMode(
                  authMode === "signin" ? "signup" : "signin"
                );
                setAuthError("");
              }}
            >
              {authMode === "signin" ? "Sign Up" : "Sign In"}
            </button>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <style>{`
        .analytics-page { display:flex; flex-direction:column; gap:20px; }
        .analytics-intro { display:flex; align-items:center; justify-content:space-between; gap:16px; flex-wrap:wrap; }
        .analytics-source-note { color:#77718a; font-size:13px; overflow-wrap:anywhere; }
        .analytics-kpi-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:16px; }
        .analytics-kpi-card { position:relative; background:#fff; border:1px solid #eeeaf5; border-radius:14px; padding:20px; min-width:0; box-shadow:0 4px 18px rgba(35,20,70,.04); }
        .analytics-kpi-icon { display:inline-flex; align-items:center; justify-content:center; width:34px; height:34px; border-radius:10px; background:#f0eaff; color:#7548c8; font-weight:700; }
        .analytics-kpi-card p { margin:14px 0 7px; color:#77718a; font-size:13px; }
        .analytics-kpi-card h2 { margin:0 0 7px; color:#28213a; font-size:clamp(19px,2vw,25px); overflow-wrap:anywhere; }
        .analytics-kpi-card small { color:#928da0; font-size:12px; }
        .analytics-content-grid { display:grid; grid-template-columns:minmax(0,1.35fr) minmax(280px,1fr); gap:18px; }
        .analytics-chart-panel,.analytics-insights-panel,.analytics-table-panel { min-width:0; padding:22px; }
        .analytics-chart-scroll { width:100%; overflow-x:auto; overflow-y:hidden; padding-bottom:8px; }
        .analytics-bars { min-height:270px; min-width:0; display:flex; align-items:flex-end; justify-content:space-around; gap:14px; padding:22px 8px 4px; }
        .analytics-bars.analytics-bars-many { min-width:760px; justify-content:space-between; gap:12px; }
        .analytics-bar-column { flex:1 1 0; min-width:0; height:230px; display:flex; flex-direction:column; align-items:center; justify-content:flex-end; gap:9px; }
        .analytics-bars-many .analytics-bar-column { min-width:46px; max-width:62px; }
        .analytics-bar-column strong { min-height:18px; font-size:11px; line-height:18px; color:#615a70; text-align:center; white-space:nowrap; font-weight:600; }
        .analytics-bar-track { height:170px; width:min(54px,78%); display:flex; align-items:flex-end; overflow:hidden; border-radius:10px 10px 4px 4px; background:#f1edfa; }
        .analytics-bar-fill { width:100%; min-height:4px; border-radius:9px 9px 3px 3px; background:linear-gradient(180deg,#a987ed,#7044c4); transition:height .3s ease; }
        .analytics-bar-column span { font-size:12px; color:#6e687b; text-align:center; white-space:nowrap; }
        .analytics-insights-list { list-style:none; padding:0; margin:16px 0 0; display:flex; flex-direction:column; gap:15px; }
        .analytics-insights-list li { display:flex; align-items:flex-start; gap:10px; padding-bottom:14px; border-bottom:1px solid #f0edf5; }
        .analytics-insights-list li:last-child { border-bottom:0; padding-bottom:0; }
        .analytics-insights-list li span { color:#8055d8; padding-top:2px; }
        .analytics-insights-list li p { margin:0; color:#514b60; line-height:1.6; font-size:14px; }
        .analytics-ai-label { color:#7650c5; background:#f1ebfc; border-radius:20px; padding:6px 10px; font-size:11px; white-space:nowrap; }
        .analytics-table-wrap { width:100%; overflow-x:auto; }
        .analytics-table { width:100%; border-collapse:collapse; text-align:left; }
        .analytics-table th,.analytics-table td { padding:13px 12px; border-bottom:1px solid #eeeaf5; }
        .analytics-table th { color:#77718a; font-size:12px; font-weight:600; }
        .analytics-table td { color:#393348; font-size:14px; }
        .analytics-error { padding:22px; border:1px solid #f0caca; }
        .analytics-error p { color:#a33b3b; }
        .analytics-message { padding:25px; }
        .analytics-no-data { color:#77718a; padding:10px 0; }
        .comparison-page { display:flex; flex-direction:column; gap:20px; }
        .comparison-select-panel { padding:22px; }
        .comparison-select-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:16px; margin:18px 0; }
        .comparison-field { display:flex; flex-direction:column; gap:8px; min-width:0; }
        .comparison-field label { color:#625b70; font-size:13px; font-weight:600; }
        .comparison-field select { width:100%; min-height:46px; padding:10px 12px; border:1px solid #e4deef; border-radius:9px; background:#fff; color:#393348; font:inherit; }
        .comparison-actions { display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
        .comparison-error { padding:14px 16px; border:1px solid #f0caca; border-radius:10px; color:#a33b3b; background:#fffafa; }
        .comparison-result-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:18px; }
        .comparison-report-card { padding:22px; min-width:0; }
        .comparison-report-card h3 { margin:0 0 5px; }
        .comparison-report-name { color:#77718a; font-size:12px; overflow-wrap:anywhere; margin:0 0 18px; }
        .comparison-metric-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; }
        .comparison-metric { background:#f8f6fc; border:1px solid #eeeaf5; border-radius:10px; padding:13px; min-width:0; }
        .comparison-metric span { display:block; color:#77718a; font-size:12px; margin-bottom:7px; }
        .comparison-metric strong { color:#29223b; font-size:clamp(15px,1.8vw,20px); overflow-wrap:anywhere; }
        .comparison-section { padding:20px 22px; }
        .comparison-section h3 { margin:0 0 14px; }
        .comparison-difference-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:12px; }
        .comparison-difference { border:1px solid #eeeaf5; border-radius:10px; padding:14px; min-width:0; }
        .comparison-difference span { display:block; color:#77718a; font-size:12px; margin-bottom:7px; }
        .comparison-difference strong { color:#302942; overflow-wrap:anywhere; }
        .comparison-detail-list { display:flex; flex-direction:column; gap:0; }
        .comparison-detail-row { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; padding:11px 0; border-bottom:1px solid #f0edf5; color:#514b60; font-size:13px; }
        .comparison-detail-row:last-child { border-bottom:0; }
        .comparison-detail-row strong { color:#302942; text-align:right; }
        .comparison-muted { color:#898397; font-size:13px; }
        .comparison-observations { margin:0; padding-left:20px; color:#514b60; line-height:1.7; }
        .comparison-subgrid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:18px; }
        .report-page { display:flex; flex-direction:column; gap:20px; }
        .report-panel { padding:28px; }
        .report-panel h1 { margin:0 0 10px; }
        .report-panel p { color:#77718a; line-height:1.6; }
        .report-actions { display:flex; align-items:center; gap:12px; flex-wrap:wrap; margin-top:20px; }
        .report-success { color:#16845b !important; margin-top:16px; }
        .report-error { color:#b42318 !important; margin-top:16px; }
        .user-email { color:#625b70; font-size:13px; }
        .logout-button { border:1px solid #e4deef; background:white; color:#7044c4; padding:9px 14px; border-radius:8px; cursor:pointer; }
        @media(max-width:1000px) { .analytics-kpi-grid { grid-template-columns:repeat(2,minmax(0,1fr)); } .analytics-content-grid { grid-template-columns:1fr; } }
        @media(max-width:560px) { .analytics-kpi-grid { grid-template-columns:1fr; } .analytics-intro { align-items:flex-start; } .analytics-bars { gap:8px; padding-left:0; padding-right:0; } .analytics-bars.analytics-bars-many { min-width:720px; } .analytics-bar-column strong { font-size:10px; } .analytics-bar-column span { font-size:11px; } .analytics-chart-panel,.analytics-insights-panel,.analytics-table-panel { padding:15px; } .comparison-select-grid,.comparison-result-grid,.comparison-subgrid { grid-template-columns:1fr; } .comparison-difference-grid { grid-template-columns:1fr; } .comparison-metric-grid { grid-template-columns:repeat(2,minmax(0,1fr)); } .comparison-report-card,.comparison-section,.comparison-select-panel { padding:15px; } }
      `}</style>

      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">✦</div>
          <h2>BizChat<span>.</span></h2>
        </div>

        <button className="new-chat" onClick={startNewChat}>
          + New Conversation
        </button>

        <p className="sidebar-label">WORKSPACE</p>

        <nav className="navigation">
          {navigation.map((item) => (
            <button
              key={item.id}
              className={`nav-item ${activeSection === item.id ? "active" : ""}`}
              onClick={() => setActiveSection(item.id)}
            >
              <span>{item.icon}</span>
              {item.label}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="ai-status">
            <span>●</span>
            Gemini AI Connected
          </div>
          <p>BizChat AI Workspace</p>
          <small>Powered by Gemini</small>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <p className="breadcrumb">
              Workspace / {sectionTitles[activeSection]}
            </p>
            <h3>{sectionTitles[activeSection]}</h3>
          </div>

          <div className="topbar-right">
            <span className="online-status">System Online</span>
            <span className="user-email">{user?.email}</span>
            <button className="logout-button" onClick={handleLogout}>
              Sign Out
            </button>
          </div>
        </header>

        <div className="page-content">
          {activeSection === "dashboard" && (
            <section className="dashboard-page">
              <div className="welcome-banner">
                <div>
                  <p className="eyebrow">YOUR BUSINESS INTELLIGENCE WORKSPACE</p>
                  <h1>Welcome to BizChat</h1>
                  <p>Upload business documents and turn information into insights.</p>
                  <button onClick={() => setActiveSection("documents")}>
                    Upload Documents →
                  </button>
                </div>
                <div className="banner-decoration"></div>
              </div>

              <div className="section-heading">
                <div>
                  <h2>Workspace Overview</h2>
                  <p>Monitor your document processing activity.</p>
                </div>
              </div>

              <div className="stats-grid">
                <div className="stat-card">
                  <div className="stat-icon purple">▤</div>
                  <p>Total Documents</p>
                  <h2>{documents.length}</h2>
                  <small>Uploaded in this session</small>
                </div>
                <div className="stat-card">
                  <div className="stat-icon green">✓</div>
                  <p>Completed</p>
                  <h2>{completed}</h2>
                  <small>Successfully processed</small>
                </div>
                <div className="stat-card">
                  <div className="stat-icon blue">▧</div>
                  <p>Total Pages</p>
                  <h2>{totalPages}</h2>
                  <small>Pages extracted</small>
                </div>
                <div className="stat-card">
                  <div className="stat-icon orange">✧</div>
                  <p>Total Chunks</p>
                  <h2>{totalChunks}</h2>
                  <small>Indexed chunks reported</small>
                </div>
              </div>

              <div className="dashboard-grid">
                <div className="panel">
                  <div className="panel-heading">
                    <div>
                      <h3>Recent Documents</h3>
                      <p>Your recently uploaded files</p>
                    </div>
                    <button onClick={() => setActiveSection("documents")}>
                      View all →
                    </button>
                  </div>

                  {documents.length === 0 ? (
                    <div className="empty-state">
                      <span>📂</span>
                      <h3>No documents yet</h3>
                      <p>Upload your first business PDF to get started.</p>
                    </div>
                  ) : (
                    documents.slice(0, 5).map((doc) => (
                      <div className="document-row" key={doc.id}>
                        <span className="pdf-icon">PDF</span>
                        <div className="document-info">
                          <strong>{doc.name}</strong>
                          <small>{doc.pages} pages · {doc.chunks} chunks</small>
                        </div>
                        <span className={`status-badge ${doc.status.toLowerCase()}`}>
                          {doc.status}
                        </span>
                      </div>
                    ))
                  )}
                </div>

                <div className="panel quick-panel">
                  <h3>Quick Actions</h3>
                  <p>Continue your work with BizChat.</p>

                  <button onClick={() => setActiveSection("documents")}>
                    <span>📄</span>
                    <div>
                      <strong>Upload Documents</strong>
                      <small>Add business PDF files</small>
                    </div>
                    →
                  </button>

                  <button onClick={startNewChat}>
                    <span>✧</span>
                    <div>
                      <strong>Ask BizChat AI</strong>
                      <small>Chat with business data</small>
                    </div>
                    →
                  </button>

                  <button onClick={() => setActiveSection("history")}>
                    <span>◷</span>
                    <div>
                      <strong>Chat History</strong>
                      <small>Continue previous chats</small>
                    </div>
                    →
                  </button>
                </div>
              </div>
            </section>
          )}

          {activeSection === "documents" && (
            <section className="documents-page">
              <div className="page-intro">
                <div>
                  <h1>Document Management</h1>
                  <p>Upload and manage your business PDF documents.</p>
                </div>
                <span className="document-count">{documents.length} Documents</span>
              </div>

              <div
                className={`upload-zone ${dragging ? "dragging" : ""}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  addFiles(e.dataTransfer.files);
                }}
              >
                <div className="upload-icon">☁</div>
                <h2>Upload Business Documents</h2>
                <p>Drag and drop your PDF files here, or browse your computer.</p>

                <label className="browse-button">
                  Browse Files
                  <input
                    type="file"
                    accept=".pdf,application/pdf"
                    multiple
                    hidden
                    onChange={(e) => {
                      addFiles(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </label>

                <small>PDF files only · Multiple files supported</small>
              </div>

              {uploadError && (
                <div className="comparison-error">
                  <strong>Upload problem</strong>
                  <p>{uploadError}</p>
                </div>
              )}

              {selectedFiles.length > 0 && (
                <div className="panel selected-panel">
                  <div className="panel-heading">
                    <h3>Selected Files ({selectedFiles.length})</h3>
                    <button onClick={() => setSelectedFiles([])}>Clear all</button>
                  </div>

                  {selectedFiles.map((file, index) => (
                    <div className="document-row" key={`${file.name}-${index}`}>
                      <span className="pdf-icon">PDF</span>
                      <div className="document-info">
                        <strong>{file.name}</strong>
                        <small>{(file.size / 1024 / 1024).toFixed(2)} MB</small>
                      </div>
                      <button
                        className="remove-file"
                        onClick={() => removeSelectedFile(index)}
                      >
                        ✕
                      </button>
                    </div>
                  ))}

                  <button
                    className="primary-button"
                    onClick={uploadDocuments}
                    disabled={uploading}
                  >
                    {uploading
                      ? "Processing documents..."
                      : `Upload ${selectedFiles.length} Documents`}
                  </button>
                </div>
              )}

              <div className="panel">
                <div className="panel-heading">
                  <div>
                    <h3>Uploaded Documents</h3>
                    <p>Processing results for this session</p>
                  </div>
                  <span>{documents.length} files</span>
                </div>

                {documentsLoading ? (
                  <div className="empty-state">
                    <h3>Loading documents...</h3>
                  </div>
                ) : documents.length === 0 ? (
                  <div className="empty-state">
                    <span>📁</span>
                    <h3>Your documents will appear here</h3>
                    <p>Upload PDF files to see their processing status.</p>
                  </div>
                ) : (
                  documents.map((doc) => (
                    <div className="document-row" key={doc.id}>
                      <span className="pdf-icon">PDF</span>
                      <div className="document-info">
                        <strong>{doc.name}</strong>
                        <small>
                          {doc.pages} pages · {doc.chunks} chunks
                          {doc.error ? ` · ${doc.error}` : ""}
                        </small>
                      </div>
                      <span className={`status-badge ${doc.status.toLowerCase()}`}>
                        {doc.status}
                      </span>
                      <button
                        className="remove-file"
                        onClick={() => deleteDocument(doc.id, doc.name)}
                        disabled={deletingId !== null}
                        title="Delete document"
                      >
                        {deletingId === doc.id ? "..." : "🗑️"}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </section>
          )}

          {activeSection === "chat" && (
            <section className="chat-page">
              <div className="chat-area">
                {messages.length === 0 ? (
                  <div className="welcome">
                    <div className="welcome-icon">✦</div>
                    <h1>What would you like to know?</h1>
                    <p>Ask questions about your business documents using Gemini AI.</p>

                    <div className="suggestion-grid">
                      {[
                        "Summarize my business report",
                        "Which month had the highest sales?",
                        "Explain the business performance",
                        "What are the key insights?"
                      ].map((item) => (
                        <button key={item} onClick={() => setQuestion(item)}>
                          ✧ {item}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="messages">
                    {messages.map((message, index) => (
                      <div key={index} className={`message ${message.sender}`}>
                        {message.sender === "assistant" && (
                          <span className="ai-message-icon">✦</span>
                        )}
                        <div className="message-content">
                          {message.sender === "assistant" ? (
                            <ReactMarkdown>
                              {(message.text || "").replace(
                                /■(?=\s*[\d,])/g,
                                "INR "
                              )}
                            </ReactMarkdown>
                          ) : (
                            message.text
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {loading && (
                  <div className="loading">
                    <span>✦</span> BizChat is thinking...
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              <div className="input-area">
                <div className="input-box">
                  <input
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") sendMessage();
                    }}
                    placeholder="Ask anything about your business data..."
                    disabled={loading}
                  />
                  <button
                    onClick={sendMessage}
                    disabled={loading || !question.trim()}
                  >
                    ↑
                  </button>
                </div>
              </div>
            </section>
          )}

          {activeSection === "history" && (
            <section className="panel history-page">
              <div className="panel-heading">
                <div>
                  <h2>Previous Conversations</h2>
                  <p>Continue where you left off.</p>
                </div>
                <button onClick={startNewChat}>+ New Chat</button>
              </div>

              {history.length === 0 ? (
                <div className="empty-state">
                  <span>💬</span>
                  <h3>No conversations yet</h3>
                  <p>Your conversations will appear here.</p>
                </div>
              ) : (
                history.map((chat) => (
                  <div className="history-row" key={chat.id}>
                    <span>💬</span>
                    <button onClick={() => openChat(chat)}>
                      <strong>{chat.title}</strong>
                      <small>{chat.messages?.length || 0} messages</small>
                    </button>
                    <button
                      className="remove-file"
                      onClick={() => deleteChat(chat.id)}
                    >
                      ✕
                    </button>
                  </div>
                ))
              )}
            </section>
          )}

          {activeSection === "analytics" && (
            <section className="analytics-page">
              <div className="page-intro analytics-intro">
                <div>
                  <h1>Business Analytics</h1>
                  <p>Understand your business performance using data from your PDFs.</p>
                </div>
                <button
                  className="primary-button"
                  onClick={fetchAnalytics}
                  disabled={analyticsLoading}
                >
                  {analyticsLoading ? "Analysing..." : "↻ Refresh Analytics"}
                </button>
              </div>

              {analyticsLoading && !analytics && (
                <div className="panel analytics-message">
                  <div className="loading">
                    <span>✦</span> Gemini is analysing your business documents...
                  </div>
                </div>
              )}

              {analyticsError && (
                <div className="panel analytics-error">
                  <h3>Analytics could not be loaded</h3>
                  <p>{analyticsError}</p>
                  <button
                    className="primary-button"
                    onClick={fetchAnalytics}
                    disabled={analyticsLoading}
                  >
                    Try Again
                  </button>
                </div>
              )}

              {analytics && (
                <>
                  <div className="analytics-source-note">
                    Analysed {analytics.documents_analyzed?.length || 0} document(s)
                    {analytics.documents_analyzed?.length > 0 && (
                      <span> · {analytics.documents_analyzed.join(", ")}</span>
                    )}
                  </div>

                  <div className="analytics-kpi-grid">
                    <div className="analytics-kpi-card">
                      <span className="analytics-kpi-icon">₹</span>
                      <p>Total Sales</p>
                      <h2>{formatCurrency(analytics.total_sales)}</h2>
                      <small>Across analysed periods</small>
                    </div>
                    <div className="analytics-kpi-card">
                      <span className="analytics-kpi-icon">◷</span>
                      <p>Average Sales</p>
                      <h2>{formatCurrency(analytics.average_sales)}</h2>
                      <small>Average per period</small>
                    </div>
                    <div className="analytics-kpi-card">
                      <span className="analytics-kpi-icon">↗</span>
                      <p>Highest Sales Period</p>
                      <h2>{analytics.highest_sales_period?.period || "—"}</h2>
                      <small>
                        {analytics.highest_sales_period
                          ? formatCurrency(analytics.highest_sales_period.sales)
                          : "No sales data found"}
                      </small>
                    </div>
                    <div className="analytics-kpi-card">
                      <span className="analytics-kpi-icon">▥</span>
                      <p>Periods Analysed</p>
                      <h2>{analytics.months_analyzed ?? 0}</h2>
                      <small>Periods with sales figures</small>
                    </div>
                  </div>

                  <div className="analytics-content-grid">
                    <div className="panel analytics-chart-panel">
                      <div className="panel-heading">
                        <div>
                          <h3>Sales by Period</h3>
                          <p>Comparison of extracted sales figures</p>
                        </div>
                      </div>

                      {analytics.sales_by_period?.length ? (
                        <div className="analytics-chart-scroll">
                          <div className={`analytics-bars ${analytics.sales_by_period.length > 8 ? "analytics-bars-many" : ""}`}>
                            {analytics.sales_by_period.map((item, index) => {
                              const maxSales = Math.max(
                                ...analytics.sales_by_period.map(
                                  (entry) => Number(entry.sales) || 0
                                ),
                                1
                              );

                              const barHeight = Math.max(
                                ((Number(item.sales) || 0) / maxSales) * 100,
                                3
                              );

                              const periodLabel = String(item.period || "");
                              const shortPeriod =
                                periodLabel.length > 3
                                  ? periodLabel.slice(0, 3)
                                  : periodLabel;

                              const chartValue =
                                (Number(item.sales) || 0) >= 100000
                                  ? `₹${(
                                      (Number(item.sales) || 0) / 100000
                                    ).toFixed(1)}L`
                                  : formatCurrency(item.sales);

                              return (
                                <div
                                  className="analytics-bar-column"
                                  key={`${item.period}-${index}`}
                                  title={`${item.period}: ${formatCurrency(item.sales)}`}
                                >
                                  <strong>{chartValue}</strong>
                                  <div className="analytics-bar-track">
                                    <div
                                      className="analytics-bar-fill"
                                      style={{ height: `${barHeight}%` }}
                                    />
                                  </div>
                                  <span>{shortPeriod}</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ) : (
                        <div className="empty-state">
                          <h3>No period-wise sales data found</h3>
                          <p>
                            The selected PDF documents did not contain readable
                            monthly or period sales figures.
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="panel analytics-insights-panel">
                      <div className="panel-heading">
                        <div>
                          <h3>Gemini Business Insights</h3>
                          <p>Findings extracted from your documents</p>
                        </div>
                        <span className="analytics-ai-label">✦ Gemini AI</span>
                      </div>

                      {analytics.business_insights?.length ? (
                        <ul className="analytics-insights-list">
                          {analytics.business_insights.map((insight, index) => (
                            <li key={index}>
                              <span>✦</span>
                              <p>{insight}</p>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="empty-state">
                          <p>
                            No additional business insights were returned for
                            these documents.
                          </p>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="panel analytics-table-panel">
                    <div className="panel-heading">
                      <div>
                        <h3>Extracted Sales Data</h3>
                        <p>Numerical values returned by the Analytics API</p>
                      </div>
                    </div>

                    {analytics.sales_by_period?.length ? (
                      <div className="analytics-table-wrap">
                        <table className="analytics-table">
                          <thead>
                            <tr><th>Period</th><th>Sales</th></tr>
                          </thead>
                          <tbody>
                            {analytics.sales_by_period.map((item, index) => (
                              <tr key={`${item.period}-row-${index}`}>
                                <td>{item.period}</td>
                                <td>{formatCurrency(item.sales)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="analytics-no-data">No sales records available.</p>
                    )}
                  </div>
                </>
              )}
            </section>
          )}

          {activeSection === "comparison" && (
            <section className="comparison-page">
              <div className="page-intro">
                <div>
                  <h1>Compare Business Documents</h1>
                  <p>Select two uploaded PDF reports to compare their business performance.</p>
                </div>
              </div>

              <div className="panel comparison-select-panel">
                <div className="panel-heading">
                  <div>
                    <h3>Select Reports</h3>
                    <p>Choose two different documents from your uploaded files.</p>
                  </div>
                  <span>
                    {documents.filter((doc) => doc.status === "Completed").length} available
                  </span>
                </div>

                {documentsLoading ? (
                  <p className="comparison-muted">Loading uploaded documents...</p>
                ) : documents.filter((doc) => doc.status === "Completed").length < 2 ? (
                  <div className="empty-state">
                    <h3>Upload at least two PDFs</h3>
                    <p>Document Comparison needs two successfully uploaded documents.</p>
                    <button
                      className="primary-button"
                      onClick={() => setActiveSection("documents")}
                    >
                      Go to My Documents
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="comparison-select-grid">
                      <div className="comparison-field">
                        <label htmlFor="comparison-document-a">Document A</label>
                        <select
                          id="comparison-document-a"
                          value={comparisonDocumentA}
                          onChange={(e) => {
                            setComparisonDocumentA(e.target.value);
                            setComparisonResult(null);
                            setComparisonError("");
                          }}
                        >
                          <option value="">Select first document</option>
                          {documents
                            .filter((doc) => doc.status === "Completed")
                            .map((doc) => (
                              <option key={doc.id} value={doc.id}>
                                {doc.name}
                              </option>
                            ))}
                        </select>
                      </div>

                      <div className="comparison-field">
                        <label htmlFor="comparison-document-b">Document B</label>
                        <select
                          id="comparison-document-b"
                          value={comparisonDocumentB}
                          onChange={(e) => {
                            setComparisonDocumentB(e.target.value);
                            setComparisonResult(null);
                            setComparisonError("");
                          }}
                        >
                          <option value="">Select second document</option>
                          {documents
                            .filter(
                              (doc) =>
                                doc.status === "Completed" &&
                                doc.id !== comparisonDocumentA
                            )
                            .map((doc) => (
                              <option key={doc.id} value={doc.id}>
                                {doc.name}
                              </option>
                            ))}
                        </select>
                      </div>
                    </div>

                    <div className="comparison-actions">
                      <button
                        className="primary-button"
                        onClick={compareDocuments}
                        disabled={
                          comparisonLoading ||
                          !comparisonDocumentA ||
                          !comparisonDocumentB ||
                          comparisonDocumentA === comparisonDocumentB
                        }
                      >
                        {comparisonLoading
                          ? "Comparing Documents..."
                          : "⇄ Compare Documents"}
                      </button>

                      <button
                        className="secondary-button"
                        onClick={() => {
                          setComparisonDocumentA("");
                          setComparisonDocumentB("");
                          setComparisonResult(null);
                          setComparisonError("");
                        }}
                        disabled={comparisonLoading}
                      >
                        Reset
                      </button>
                    </div>
                  </>
                )}
              </div>

              {comparisonLoading && (
                <div className="panel analytics-message">
                  <div className="loading">
                    <span>✦</span> Gemini is comparing both business reports...
                  </div>
                </div>
              )}

              {comparisonError && (
                <div className="comparison-error">
                  <strong>Comparison could not be completed</strong>
                  <p>{comparisonError}</p>
                </div>
              )}

              {comparisonResult && (
                <>
                  <div className="comparison-result-grid">
                    {[
                      {
                        key: "document_a",
                        title: "Document A",
                        name: comparisonResult.documents_compared?.[0]
                      },
                      {
                        key: "document_b",
                        title: "Document B",
                        name: comparisonResult.documents_compared?.[1]
                      }
                    ].map(({ key, title, name }) => {
                      const report = comparisonResult[key] || {};

                      return (
                        <div className="panel comparison-report-card" key={key}>
                          <h3>{title}</h3>
                          <p className="comparison-report-name">
                            {name || "Selected report"}
                          </p>

                          <div className="comparison-metric-grid">
                            <div className="comparison-metric">
                              <span>Total Sales</span>
                              <strong>{formatOptionalCurrency(report.total_sales)}</strong>
                            </div>
                            <div className="comparison-metric">
                              <span>Total Expenses</span>
                              <strong>{formatOptionalCurrency(report.total_expenses)}</strong>
                            </div>
                            <div className="comparison-metric">
                              <span>Total Profit</span>
                              <strong>{formatOptionalCurrency(report.total_profit)}</strong>
                            </div>
                            <div className="comparison-metric">
                              <span>Profit Margin</span>
                              <strong>{formatOptionalPercent(report.profit_margin)}</strong>
                            </div>
                          </div>

                          <div className="comparison-section" style={{ padding: "18px 0 0" }}>
                            <h3>Key Findings</h3>
                            {report.key_findings?.length ? (
                              <ul className="comparison-observations">
                                {report.key_findings.map((finding, index) => (
                                  <li key={index}>{finding}</li>
                                ))}
                              </ul>
                            ) : (
                              <p className="comparison-muted">
                                No key findings returned.
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="panel comparison-section">
                    <h3>Performance Differences (Document B − Document A)</h3>
                    <div className="comparison-difference-grid">
                      <div className="comparison-difference">
                        <span>Sales Difference</span>
                        <strong>
                          {formatOptionalCurrency(
                            comparisonResult.comparison?.sales_difference_b_minus_a
                          )}
                        </strong>
                      </div>
                      <div className="comparison-difference">
                        <span>Sales Change</span>
                        <strong>
                          {formatOptionalPercent(
                            comparisonResult.comparison?.sales_change_percent
                          )}
                        </strong>
                      </div>
                      <div className="comparison-difference">
                        <span>Expenses Difference</span>
                        <strong>
                          {formatOptionalCurrency(
                            comparisonResult.comparison?.expenses_difference_b_minus_a
                          )}
                        </strong>
                      </div>
                      <div className="comparison-difference">
                        <span>Profit Difference</span>
                        <strong>
                          {formatOptionalCurrency(
                            comparisonResult.comparison?.profit_difference_b_minus_a
                          )}
                        </strong>
                      </div>
                      <div className="comparison-difference">
                        <span>Profit Change</span>
                        <strong>
                          {formatOptionalPercent(
                            comparisonResult.comparison?.profit_change_percent
                          )}
                        </strong>
                      </div>
                      <div className="comparison-difference">
                        <span>Profit Margin Difference</span>
                        <strong>
                          {comparisonResult.comparison?.profit_margin_difference_percentage_points == null
                            ? "Not available"
                            : `${comparisonResult.comparison.profit_margin_difference_percentage_points.toFixed(2)} percentage points`}
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div className="panel comparison-section">
                    <h3>Monthly Sales Comparison</h3>
                    <div className="comparison-subgrid">
                      <div>
                        <h3>Document A</h3>
                        {renderComparisonList(
                          comparisonResult.document_a?.monthly_sales,
                          ["sales"]
                        )}
                      </div>
                      <div>
                        <h3>Document B</h3>
                        {renderComparisonList(
                          comparisonResult.document_b?.monthly_sales,
                          ["sales"]
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="panel comparison-section">
                    <h3>Product Category Performance</h3>
                    <div className="comparison-subgrid">
                      <div>
                        <h3>Document A</h3>
                        {renderComparisonList(
                          comparisonResult.document_a?.category_performance
                        )}
                      </div>
                      <div>
                        <h3>Document B</h3>
                        {renderComparisonList(
                          comparisonResult.document_b?.category_performance
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="panel comparison-section">
                    <h3>Regional Performance</h3>
                    <div className="comparison-subgrid">
                      <div>
                        <h3>Document A</h3>
                        {renderComparisonList(
                          comparisonResult.document_a?.regional_performance
                        )}
                      </div>
                      <div>
                        <h3>Document B</h3>
                        {renderComparisonList(
                          comparisonResult.document_b?.regional_performance
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="panel comparison-section">
                    <h3>Gemini Overall Observations</h3>
                    {comparisonResult.overall_observations?.length ? (
                      <ul className="comparison-observations">
                        {comparisonResult.overall_observations.map((item, index) => (
                          <li key={index}>{item}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="comparison-muted">
                        No overall observations returned.
                      </p>
                    )}
                  </div>
                </>
              )}
            </section>
          )}

          {activeSection === "reports" && (
            <section className="report-page">
              <div className="page-intro">
                <div>
                  <h1>Business Intelligence Report</h1>
                  <p>
                    Generate a professional PDF report using your uploaded
                    business documents.
                  </p>
                </div>
              </div>

              <div className="panel report-panel">
                <div className="welcome-icon">✦</div>
                <h1>Generate Your Business Report</h1>
                <p>
                  BizChat will process your available business information
                  and prepare a downloadable PDF report.
                </p>

                <div className="report-actions">
                  <button
                    className="primary-button"
                    onClick={generateReport}
                    disabled={reportLoading}
                  >
                    {reportLoading
                      ? "Generating PDF..."
                      : "Generate & Download PDF"}
                  </button>
                </div>

                {reportSuccess && (
                  <p className="report-success">{reportSuccess}</p>
                )}

                {reportError && (
                  <p className="report-error">{reportError}</p>
                )}
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}

export default App;

