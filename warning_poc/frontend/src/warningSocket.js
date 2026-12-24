const WS_URL = "ws://localhost:8000/ws";

export function connectWarningSocket({ onMessage, onStatus }) {
  let socket = null;
  let closedByUser = false;
  let retryTimer = null;

  function connect() {
    onStatus("connecting");
    socket = new WebSocket(WS_URL);

    socket.onopen = () => {
      onStatus("connected");
    };

    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        onMessage(data);
      } catch {
        onStatus("error");
      }
    };

    socket.onerror = () => {
      onStatus("error");
    };

    socket.onclose = () => {
      onStatus("disconnected");
      if (!closedByUser) {
        retryTimer = setTimeout(connect, 1500);
      }
    };
  }

  connect();

  return function disconnect() {
    closedByUser = true;
    clearTimeout(retryTimer);
    if (socket) {
      socket.close();
    }
  };
}
