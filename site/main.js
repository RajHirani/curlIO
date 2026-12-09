// Fills the download section from the latest GitHub release. The only request this page makes.
const REPO = "RajHirani/curlIO";

const kinds = [
  // [os, pattern, label]
  ["windows", /-setup\.exe$/i, "Installer (.exe)"],
  ["windows", /\.msi$/i, "Installer (.msi)"],
  ["windows", /windows.*portable\.zip$/i, "Portable (.zip)"],
  ["macos", /aarch64\.dmg$/i, "Apple Silicon (.dmg)"],
  ["macos", /x64\.dmg$/i, "Intel (.dmg)"],
  ["macos", /macos-aarch64-portable\.zip$/i, "Apple Silicon portable (.zip)"],
  ["macos", /macos-x64-portable\.zip$/i, "Intel portable (.zip)"],
  ["linux", /\.AppImage$/i, "AppImage (portable)"],
  ["linux", /\.deb$/i, "Debian / Ubuntu (.deb)"],
  ["linux", /\.rpm$/i, "Fedora / RHEL (.rpm)"],
];

const detectOS = () => {
  const p = (navigator.userAgentData?.platform || navigator.platform || navigator.userAgent).toLowerCase();
  if (p.includes("win")) return "windows";
  if (p.includes("mac")) return "macos";
  if (p.includes("linux") || p.includes("x11")) return "linux";
  return null;
};

const size = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

async function load() {
  const os = detectOS();
  if (os) {
    document.querySelector(`[data-os="${os}"]`)?.classList.add("match");
    document.getElementById("hero-note").textContent = `Detected ${{ windows: "Windows", macos: "macOS", linux: "Linux" }[os]}. Other platforms below.`;
  }
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: "application/vnd.github+json" } });
    if (!res.ok) throw new Error(String(res.status));
    const rel = await res.json();
    const version = String(rel.tag_name).replace(/^v/, "");
    document.getElementById("dl-version").textContent = `Latest version: ${version}`;
    for (const [target, pattern, label] of kinds) {
      const asset = rel.assets.find((a) => pattern.test(a.name));
      if (!asset) continue;
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = asset.browser_download_url;
      a.innerHTML = "<span></span><span class='size'></span>";
      a.children[0].textContent = label;
      a.children[1].textContent = size(asset.size);
      li.append(a);
      document.querySelector(`[data-links="${target}"]`).append(li);
    }
    const first = os && document.querySelector(`[data-links="${os}"] a`);
    if (first) document.getElementById("hero-download").href = first.href;
  } catch {
    document.getElementById("dl-version").textContent = "";
    document.getElementById("dl-fallback").hidden = false;
    document.getElementById("hero-download").href = `https://github.com/${REPO}/releases/latest`;
  }
}
load();
