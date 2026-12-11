// A small app with a few mistakes left in on purpose. Run `npm run example:vite`, open the
// page, and Mudara's feedback appears in the terminal and in the badge at the bottom right.
// Fix a mistake, save, and it updates. Nothing here wires Mudara in: the plugin does that.

const app = document.getElementById("app");

app.innerHTML = `
  <h1>Team settings</h1>
  <h3>Notifications</h3>
  <p>Choose how your team hears about changes — sent weekly.</p>
  <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="48" height="48">
  <label for="name">Name</label>
  <input id="name" type="text">
  <input type="email" placeholder="Email">
  <button type="button" style="height: 24px">Save changes</button>
`;
