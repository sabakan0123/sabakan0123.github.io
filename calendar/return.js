// Keep the registered GitHub callback and old calendar bookmarks working.
// Pass the one-time response in the fragment so it is not sent to Pages twice.
const params = new URLSearchParams(location.search);
if (params.has("code") || params.has("error")) {
  const response = new URLSearchParams();
  for (const key of ["code", "state", "error"]) {
    if (params.has(key)) response.set(key, params.get(key));
  }
  location.replace("/#oauth:" + response.toString());
} else {
  location.replace("/" + location.hash);
}
