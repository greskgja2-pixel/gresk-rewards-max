/**
 * Página "Como atualizar" – Gresk Rewards MAX
 * Lê o updateInfo (salvo pelo updater.js no service worker) e oferece:
 * baixar o .zip, instruções e "recarregar extensão" (chrome.runtime.reload relê os arquivos do disco).
 */

const $ = id => document.getElementById(id);

function render(info) {
  const current = chrome.runtime.getManifest().version;
  $("current").textContent = `v${current}`;
  $("latest").textContent = info?.latest ? `v${info.latest}` : "?";

  const available = !!info?.available;
  $("title").textContent = available ? `🚀 Nova versão ${info.latest} disponível!` : "Atualização da extensão";
  $("steps").hidden = !available;
  $("upToDate").hidden = available || !info?.latest;

  const notes = info?.notes || [];
  $("notesBox").hidden = !available || notes.length === 0;
  $("notes").innerHTML = "";
  for (const n of notes) {
    const li = document.createElement("li");
    li.textContent = n;
    $("notes").appendChild(li);
  }

  if (info?.download) $("download").href = info.download;

  $("error").hidden = !info?.error;
  $("error").textContent = info?.error ? `Não consegui verificar agora (${info.error}). Tente de novo em instantes.` : "";
}

async function load() {
  const { updateInfo } = await chrome.storage.local.get("updateInfo");
  render(updateInfo);
}

$("check").addEventListener("click", async () => {
  $("check").textContent = "Verificando…";
  const res = await chrome.runtime.sendMessage({ type: "CHECK_UPDATE" }).catch(() => null);
  render(res?.update);
  $("check").textContent = "Verificar de novo";
});

$("reload").addEventListener("click", () => {
  // Relê os arquivos da pasta. Se a versão nova estiver lá, a extensão volta já atualizada.
  chrome.runtime.reload();
});

load();
