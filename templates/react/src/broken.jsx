import { createRoot } from "react-dom/client";

// The same screen without Mudara's components. Every line below is a mistake the audit catches.
function Broken() {
  return (
    <main>
      <h1>New task</h1>
      <h3 style={{ fontSize: 15 }}>Details &#8212; draft</h3>
      <input placeholder="Task name" />
      <select style={{ paddingRight: 4, appearance: "none" }}>
        <option>High priority, needs a reviewer from the finance team today</option>
      </select>
      <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="40" height="40" />
      <button type="button" style={{ height: 24, outline: "none" }}>Save task</button>
    </main>
  );
}

createRoot(document.getElementById("root")).render(<Broken />);
