<!-- The same screen without Mudara's components. Every line below is a mistake the audit catches. -->
<template>
  <main>
    <h1>New task</h1>
    <h3 style="font-size: 15px">Details &#8212; draft</h3>
    <input placeholder="Task name" />
    <select style="padding-right: 4px; appearance: none">
      <option>High priority, needs a reviewer from the finance team today</option>
    </select>
    <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="40" height="40" />
    <button type="button" style="height: 24px; outline: none">Save task</button>
  </main>
</template>
