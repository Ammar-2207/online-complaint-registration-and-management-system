import React, { useEffect, useState, useRef } from 'react';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';

const AgentDashboard = () => {
  const { user } = useAuth();
  const [complaints, setComplaints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [chatOpen, setChatOpen] = useState(false);
  const [activeComplaint, setActiveComplaint] = useState(null);
  const [messages, setMessages] = useState([]);
  const [newMessage, setNewMessage] = useState('');
  const [unread, setUnread] = useState({}); // complaintId: true if unread
  const pollingRef = useRef(null);

  const fetchMessages = async (complaintId) => {
    try {
      const res = await axios.get(`/api/complaints/${complaintId}/messages`);
      setMessages(res.data.messages);
      setUnread((prev) => ({ ...prev, [complaintId]: false }));
    } catch (err) {
      // handle error
    }
  };

  useEffect(() => {
    const fetchComplaints = async () => {
      try {
        // Fetch all complaints and filter by handlerName (agent's name or id)
        const res = await axios.get('/api/complaints/assigned');
        const assigned = res.data.filter(
          (c) => c.handlerName === user.name || c.handlerName === user.id
        );
        setComplaints(assigned);
      } catch (err) {
        setError('Failed to fetch complaints');
      } finally {
        setLoading(false);
      }
    };
    if (user) fetchComplaints();
  }, [user]);

  const handleStatusChange = async (complaintId, newStatus) => {
    try {
      await axios.patch(`/api/complaints/${complaintId}`, { status: newStatus });
      setComplaints((prev) =>
        prev.map((c) =>
          c._id === complaintId ? { ...c, status: newStatus } : c
        )
      );
    } catch (err) {
      setError('Failed to update status');
    }
  };

  const openChat = (complaint) => {
    setActiveComplaint(complaint);
    setChatOpen(true);
    fetchMessages(complaint._id);
    // Start polling for new messages
    pollingRef.current = setInterval(() => fetchMessages(complaint._id), 3000);
    setUnread((prev) => ({ ...prev, [complaint._id]: false }));
  };
  const closeChat = () => {
    setChatOpen(false);
    setActiveComplaint(null);
    setMessages([]);
    if (pollingRef.current) clearInterval(pollingRef.current);
  };
  const sendMessage = async () => {
    if (newMessage.trim() === '' || !activeComplaint) return;
    try {
      await axios.post(`/api/complaints/${activeComplaint._id}/messages`, { text: newMessage });
      setNewMessage('');
      fetchMessages(activeComplaint._id);
    } catch (err) {
      // handle error
    }
  };

  // Poll for unread messages for all complaints (basic logic)
  useEffect(() => {
    const pollUnread = async () => {
      for (const c of complaints) {
        try {
          const res = await axios.get(`/api/complaints/${c._id}/messages`);
          if (res.data.messages.length > 0) {
            const last = res.data.messages[res.data.messages.length - 1];
            if (last.sender !== 'agent') {
              setUnread((prev) => ({ ...prev, [c._id]: true }));
            }
          }
        } catch {}
      }
    };
    const interval = setInterval(pollUnread, 5000);
    return () => clearInterval(interval);
  }, [complaints]);

  if (loading) return <div>Loading...</div>;

  return (
    <div className="max-w-5xl mx-auto p-6">
      <h1 className="text-2xl font-bold mb-4">Agent Dashboard</h1>
      {error && <div className="bg-red-100 text-red-700 p-2 mb-4">{error}</div>}
      {complaints.length === 0 ? (
        <div>No complaints assigned to you yet.</div>
      ) : (
        <table className="min-w-full divide-y divide-gray-200 bg-white rounded shadow">
          <thead>
            <tr>
              <th className="px-4 py-2">Title</th>
              <th className="px-4 py-2">Status</th>
              <th className="px-4 py-2">Customer</th>
              <th className="px-4 py-2">Created</th>
              <th className="px-4 py-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {complaints.map((c) => (
              <tr key={c._id}>
                <td className="px-4 py-2">
                  <div>
                    <div className="font-medium">{c.title}</div>
                    {c.attachment && (
                      <a
                        href={`http://localhost:5000/uploads/${c.attachment}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-blue-600 hover:text-blue-800 inline-flex items-center mt-1"
                      >
                        📎 View Attachment
                      </a>
                    )}
                  </div>
                </td>
                <td className="px-4 py-2">
                  <select
                    value={c.status}
                    onChange={(e) => handleStatusChange(c._id, e.target.value)}
                    className="border rounded px-2 py-1"
                  >
                    <option value="pending">Pending</option>
                    <option value="in-progress">In Progress</option>
                    <option value="resolved">Resolved</option>
                  </select>
                </td>
                <td className="px-4 py-2">
                  <div className="text-sm">
                    <div className="font-medium">{c.userName || 'Unknown User'}</div>
                    <div className="text-gray-500 text-xs">{c.userEmail || ''}</div>
                  </div>
                </td>
                <td className="px-4 py-2 text-sm text-gray-500">
                  {new Date(c.createdAt).toLocaleDateString()}
                </td>
                <td className="px-4 py-2">
                  <button
                    className="bg-blue-500 text-white px-3 py-1 rounded relative"
                    onClick={() => openChat(c)}
                  >
                    Chat
                    {unread[c._id] && (
                      <span className="absolute top-0 right-0 bg-red-500 text-white text-xs rounded-full px-1">!</span>
                    )}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {chatOpen && activeComplaint && (
        <div className="fixed inset-0 bg-black bg-opacity-40 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg p-6 max-w-md w-full mx-4">
            <h2 className="text-lg font-bold mb-2">Chat with Customer</h2>
            <div className="h-48 overflow-y-auto border rounded p-2 mb-4 bg-gray-50">
              {messages.length === 0 ? (
                <div className="text-gray-400 text-center">No messages yet.</div>
              ) : (
                messages.map((msg, idx) => (
                  <div
                    key={idx}
                    className={`mb-2 text-sm ${msg.sender === 'agent' ? 'text-blue-700 text-right' : 'text-gray-700 text-left'}`}
                  >
                    <span className="font-semibold">{msg.sender === 'agent' ? 'You' : 'Customer'}: </span>
                    {msg.text}
                    <span className="ml-2 text-xs text-gray-400">{new Date(msg.timestamp).toLocaleTimeString()}</span>
                  </div>
                ))
              )}
            </div>
            <div className="flex space-x-2">
              <input
                type="text"
                className="flex-1 border rounded px-2 py-1"
                placeholder="Type a message..."
                value={newMessage}
                onChange={e => setNewMessage(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') sendMessage(); }}
              />
              <button
                className="bg-blue-600 text-white px-4 py-1 rounded"
                onClick={sendMessage}
              >
                Send
              </button>
              <button
                className="bg-gray-300 text-gray-700 px-3 py-1 rounded ml-2"
                onClick={closeChat}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AgentDashboard; 