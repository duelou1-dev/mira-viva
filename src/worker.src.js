import { DurableObject } from "cloudflare:workers";

// a pagina do jogo vem do repositorio publico do projeto; assim, atualizar a pagina nao exige republicar o servidor
const EMBUTIDA = __HTML__;
const ORIGEM = "https://raw.githubusercontent.com/duelou1-dev/mira-viva/main/src/index.html";
let pagina = null, paginaEm = 0;
async function html() {
  if (EMBUTIDA) return EMBUTIDA;
  const agora = Date.now();
  if (pagina && agora - paginaEm < 30000) return pagina;
  try {
    const r = await fetch(ORIGEM, { cf: { cacheTtl: 30, cacheEverything: true } });
    if (r.ok) { const t = await r.text(); if (t.indexOf("<!DOCTYPE html>") === 0) { pagina = t; paginaEm = agora; } }
  } catch (e) {}
  return pagina || "<!DOCTYPE html><meta charset=utf-8><title>Mira Viva</title><p style='font-family:sans-serif;padding:24px'>O Mira Viva está atualizando. Recarregue em instantes.</p>";
}

// dano por zona e intervalo minimo (ms) entre tiros aceitos, por arma
const ARMAS = {
  pistola: { d: { cabeca: 40, tronco: 25, membro: 15 }, i: 190 },
  fuzil: { d: { cabeca: 30, tronco: 18, membro: 11 }, i: 85 },
  precisao: { d: { cabeca: 100, tronco: 70, membro: 40 }, i: 1100 }
};
// pecas das armas: tipo (um por arma), armas que aceitam, e o que mudam no dano e no intervalo entre tiros
const VAGAS = 3;
const PECAS = {
  sil: { s: "cano", a: ["pistola", "fuzil", "precisao"], dano: 0.9 },
  freio: { s: "cano", a: ["pistola", "fuzil", "precisao"] },
  longo: { s: "cano", a: ["fuzil", "precisao"], dano: 1.1 },
  ext: { s: "pente", a: ["pistola", "fuzil", "precisao"] },
  rap: { s: "pente", a: ["pistola", "fuzil", "precisao"] },
  leve: { s: "coronha", a: ["fuzil", "precisao"] },
  pesada: { s: "coronha", a: ["fuzil", "precisao"] },
  vert: { s: "punho", a: ["fuzil"] },
  ang: { s: "punho", a: ["fuzil"] },
  borr: { s: "punho", a: ["pistola"] },
  gat: { s: "gatilho", a: ["pistola", "fuzil"], cad: 0.88 }
};
// confere as pecas enviadas e devolve dano e intervalo da arma; lista invalida vale como arma sem pecas
function numeros(nome, lista) {
  const id = ARMAS[nome] ? nome : "pistola";
  const base = ARMAS[id];
  let dano = 1, cad = 1;
  if (Array.isArray(lista) && lista.length <= VAGAS) {
    const usados = {};
    let ok = true, d = 1, c = 1;
    for (const x of lista) {
      const q = typeof x === "string" ? PECAS[x] : null;
      if (!q || q.a.indexOf(id) < 0 || usados[q.s]) { ok = false; break; }
      usados[q.s] = true;
      if (q.dano) d *= q.dano;
      if (q.cad) c *= q.cad;
    }
    if (ok) { dano = d; cad = c; }
  }
  return {
    i: base.i * cad,
    d: { cabeca: Math.round(base.d.cabeca * dano), tronco: Math.round(base.d.tronco * dano), membro: Math.round(base.d.membro * dano) }
  };
}
const VIDA = 100;
const GRANADAS = 2;          // granadas por rodada
const PAVIO = 3000;          // tempo ate explodir, em milissegundos
const DANO_GRANADA = 60;     // quem nao saiu de perto
const DANO_GRANADA_LONGE = 15; // quem se afastou a tempo
const META = 3;                 // rodadas para vencer a partida
const CONTAGEM = 3600;          // ms da contagem 3-2-1
const PAUSA_RODADA = 4000;      // ms entre rodadas
const GRACA = 15000;            // ms que a vaga fica guardada se a conexao cair
const LIMPEZA = 10 * 60 * 1000; // sala vazia some depois disso

const ICONE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="96" fill="#0a0c10"/><g fill="none" stroke="#ffb21a" stroke-width="30" stroke-linecap="round"><circle cx="256" cy="256" r="150"/><path d="M256 46v100M256 366v100M46 256h100M366 256h100"/></g><circle cx="256" cy="256" r="26" fill="#ffb21a"/></svg>';
const MANIFESTO = JSON.stringify({
  name: "Mira Viva", short_name: "Mira Viva", start_url: "/", display: "fullscreen", orientation: "any",
  background_color: "#0a0c10", theme_color: "#0a0c10", lang: "pt-BR",
  icons: [{ src: "/icone.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }]
});

function json(o, status) {
  return new Response(JSON.stringify(o), {
    status: status || 200,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    const p = u.pathname;
    if (p === "/" || p === "/index.html") {
      return new Response(await html(), {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-cache",
          "x-content-type-options": "nosniff",
          "referrer-policy": "no-referrer",
          "permissions-policy": "camera=(self), microphone=(), geolocation=()"
        }
      });
    }
    if (p === "/icone.svg") return new Response(ICONE, { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" } });
    if (p === "/manifest.webmanifest") return new Response(MANIFESTO, { headers: { "content-type": "application/manifest+json", "cache-control": "public, max-age=3600" } });
    if (p === "/api/sala" && req.method === "POST") {
      for (let i = 0; i < 8; i++) {
        const codigo = String(1000 + Math.floor(Math.random() * 9000));
        const stub = env.SALAS.get(env.SALAS.idFromName(codigo));
        const r = await stub.fetch("https://sala/criar?codigo=" + codigo, { method: "POST" });
        if (r.status === 200) return json({ codigo: codigo });
      }
      return json({ erro: "Sem salas livres agora. Tente de novo." }, 503);
    }
    const partes = p.split("/");   // ["", "api", "sala", "1234", "ws"?]
    if (partes[1] === "api" && partes[2] === "sala" && partes[3] && partes[3].length === 4 && Number(partes[3]) >= 1000) {
      const stub = env.SALAS.get(env.SALAS.idFromName(partes[3]));
      if (partes[4] === "ws") {
        if (req.headers.get("Upgrade") !== "websocket") return json({ erro: "Esperava WebSocket" }, 426);
        return stub.fetch(req);
      }
      if (!partes[4] && req.method === "GET") return stub.fetch("https://sala/info");
    }
    return json({ erro: "Não encontrado" }, 404);
  }
};

export class Sala extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.s = null;
    ctx.blockConcurrencyWhile(async () => {
      this.s = (await ctx.storage.get("s")) || null;
    });
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  vivos(menos) {
    return this.ctx.getWebSockets().filter((w) => w !== menos && w.readyState === 1);
  }

  conexoes(id, menos) {
    return this.vivos(menos).filter((w) => { const a = w.deserializeAttachment(); return a && a.id === id; });
  }

  async salvar() {
    await this.ctx.storage.put("s", this.s);
  }

  // quem esta na sala sem conexao entra no prazo de espera
  conferir(menos) {
    const agora = Date.now();
    for (const k of Object.keys(this.s.j)) {
      const j = this.s.j[k];
      if (this.conexoes(Number(k), menos).length === 0) { if (!j.fora) j.fora = agora; }
      else j.fora = 0;
    }
  }

  // marca o proximo despertar: fim de fase, fim do prazo de quem caiu, ou limpeza
  async agendar() {
    const s = this.s, agora = Date.now();
    let t = 0;
    const quer = (x) => { if (x && (!t || x < t)) t = x; };
    if ((s.fase === "contagem" || s.fase === "fimRodada") && s.fimEm) quer(s.fimEm);
    const ids = Object.keys(s.j);
    for (const k of ids) if (s.j[k].fora) quer(s.j[k].fora + GRACA);
    if (ids.length === 0) quer((s.vazioEm || agora) + LIMPEZA);
    if (!t) t = agora + LIMPEZA;
    await this.ctx.storage.setAlarm(Math.max(t, agora + 50));
  }

  difundir(menos) {
    const s = this.s, j = {};
    for (const k of Object.keys(s.j)) { const x = s.j[k]; j[k] = { nome: x.nome, vida: x.vida, pronto: x.pronto, vitorias: x.vitorias, fora: !!x.fora }; }
    for (const w of this.vivos(menos)) {
      const a = w.deserializeAttachment();
      if (!a) continue;
      try {
        w.send(JSON.stringify({
          t: "estado", voce: a.id, granadas: GRANADAS, codigo: s.codigo, fase: s.fase, rodada: s.rodada, fimEm: s.fimEm,
          agora: Date.now(), j: j, vencedorRodada: s.vencedorRodada, campeao: s.campeao, meta: META, vidaMax: VIDA
        }));
      } catch (e) {}
    }
  }

  enviar(id, msg, menos) {
    for (const w of this.conexoes(id, menos)) { try { w.send(JSON.stringify(msg)); } catch (e) {} }
  }

  recusa(texto, codigo) {
    const par = new WebSocketPair();
    par[1].accept();
    par[1].send(JSON.stringify({ t: "erro", msg: texto }));
    par[1].close(codigo, "recusado");
    return new Response(null, { status: 101, webSocket: par[0] });
  }

  async fetch(req) {
    const u = new URL(req.url);
    const agora = Date.now();
    if (u.pathname === "/criar") {
      if (this.s && (Object.keys(this.s.j).length > 0 || agora - (this.s.vazioEm || this.s.criadaEm) < LIMPEZA)) return json({ erro: "ocupada" }, 409);
      this.s = { codigo: u.searchParams.get("codigo"), fase: "espera", rodada: 0, j: {}, fimEm: 0, criadaEm: agora, vazioEm: agora, vencedorRodada: 0, campeao: 0 };
      await this.salvar();
      await this.agendar();
      return json({ ok: true });
    }
    if (u.pathname === "/info") {
      if (!this.s) return json({ existe: false });
      return json({ existe: true, vagas: 2 - Object.keys(this.s.j).length });
    }
    // entrada por WebSocket
    if (!this.s) return this.recusa("Essa sala não existe. Confira o código.", 4004);
    const s = this.s;
    this.conferir();
    let tk = (u.searchParams.get("tk") || "").slice(0, 40);
    if (tk.length < 8) tk = crypto.randomUUID();
    let nome = (u.searchParams.get("nome") || "").replace(/[<>&"']/g, "").trim().slice(0, 14);
    let id = 0;
    for (const k of Object.keys(s.j)) if (s.j[k].tk === tk) id = Number(k);
    if (id) {
      // mesma pessoa voltando: fecha a conexao antiga, se houver, e retoma a vaga
      for (const w of this.conexoes(id)) { try { w.serializeAttachment(null); w.close(4010, "substituida"); } catch (e) {} }
      s.j[id].fora = 0;
    } else {
      if (Object.keys(s.j).length >= 2) return this.recusa("Essa sala já tem dois jogadores.", 4009);
      id = s.j["1"] ? 2 : 1;
      if (!nome) nome = "Jogador " + id;
      s.j[id] = { nome: nome, vida: VIDA, pronto: false, vitorias: 0, tk: tk, fora: 0 };
      if (s.fase !== "espera") { s.fase = "espera"; this.zerar(); }
    }
    const par = new WebSocketPair();
    this.ctx.acceptWebSocket(par[1]);
    par[1].serializeAttachment({ id: id, ultimo: 0 });
    s.vazioEm = 0;
    await this.salvar();
    await this.agendar();
    this.difundir();
    return new Response(null, { status: 101, webSocket: par[0] });
  }

  zerar() {
    for (const k of Object.keys(this.s.j)) { const j = this.s.j[k]; j.vida = VIDA; j.pronto = false; j.vitorias = 0; }
    this.s.rodada = 0; this.s.vencedorRodada = 0; this.s.campeao = 0; this.s.fimEm = 0;
  }

  comecarContagem() {
    const s = this.s;
    for (const k of Object.keys(s.j)) { s.j[k].vida = VIDA; s.j[k].gr = 0; s.j[k].grVem = 0; s.j[k].grEm = 0; }
    s.fase = "contagem";
    s.fimEm = Date.now() + CONTAGEM;
  }

  async webSocketMessage(ws, texto) {
    if (typeof texto !== "string" || texto.length > 200 || !this.s) return;
    let m;
    try { m = JSON.parse(texto); } catch (e) { return; }
    const a = ws.deserializeAttachment();
    if (!a) return;
    const s = this.s, eu = s.j[a.id], outroId = a.id === 1 ? 2 : 1, outro = s.j[outroId];
    if (!eu) return;

    if (m.t === "sair") {
      // saida por vontade propria: libera a vaga na hora
      delete s.j[a.id];
      ws.serializeAttachment(null);
      if (Object.keys(s.j).length > 0) {
        const estavaJogando = s.fase !== "espera";
        s.fase = "espera";
        this.zerar();
        for (const w of this.vivos(ws)) { try { w.send(JSON.stringify({ t: "saiu", jogando: estavaJogando })); } catch (e) {} }
      } else s.vazioEm = Date.now();
      await this.salvar();
      await this.agendar();
      this.difundir(ws);
      try { ws.close(1000, "saiu"); } catch (e) {}
      return;
    }

    if (m.t === "pronto") {
      if (s.fase !== "espera" && s.fase !== "fim") return;
      eu.pronto = true;
      if (outro && outro.pronto && !outro.fora) {
        this.zerar();
        s.rodada = 1;
        this.comecarContagem();
      }
      await this.salvar();
      await this.agendar();
      this.difundir();
      return;
    }

    // granada sem resposta (quem recebeu ficou calado): vale o dano cheio assim que ele mandar qualquer outra coisa
    if (eu.grVem && m.t !== "granadaFim" && s.fase === "luta" && outro && Date.now() - eu.grVem > PAVIO + 1500) {
      eu.grVem = 0;
      await this.ferir(outroId, a.id, DANO_GRANADA, "granada");
      if (s.fase !== "luta") return;
    }
    if (m.t === "tiro") {
      if (s.fase !== "luta" || !outro || outro.fora) return;
      const arma = numeros(m.arma, m.pecas);
      const agora = Date.now();
      if (agora - a.ultimo < arma.i) return;
      a.ultimo = agora;
      ws.serializeAttachment(a);
      this.enviar(outroId, { t: "tiroOponente" });
      const dano = arma.d[m.zona];
      if (!dano) return;
      await this.ferir(a.id, outroId, dano, m.zona);
      return;
    }

    // granada: quem joga avisa; ela aparece na tela do outro, que tem 3 segundos para sair de perto
    if (m.t === "granada") {
      if (s.fase !== "luta" || !outro || outro.fora) return;
      const agora = Date.now();
      if ((eu.gr || 0) >= GRANADAS || (eu.grEm && agora - eu.grEm < 4000)) return;
      eu.gr = (eu.gr || 0) + 1; eu.grEm = agora;
      outro.grVem = agora;
      this.enviar(outroId, { t: "granadaVem", ms: PAVIO });
      this.enviar(a.id, { t: "granadaFoi", restam: GRANADAS - eu.gr });
      await this.salvar();
      return;
    }
    // quem recebeu a granada informa se conseguiu se afastar; o servidor so aceita perto do fim do pavio
    if (m.t === "granadaFim") {
      if (s.fase !== "luta" || !outro || !eu.grVem) return;
      const passou = Date.now() - eu.grVem;
      if (passou < PAVIO - 600 || passou > PAVIO + 4000) { if (passou > PAVIO + 4000) eu.grVem = 0; return; }
      eu.grVem = 0;
      await this.ferir(outroId, a.id, m.esc === true ? DANO_GRANADA_LONGE : DANO_GRANADA, "granada");
      return;
    }
  }

  // tira vida de quem foi atingido, avisa os dois e fecha a rodada se a vida zerou
  async ferir(deId, paraId, dano, zona) {
    const s = this.s, eu = s.j[deId], outro = s.j[paraId];
    if (!eu || !outro || s.fase !== "luta") return;
    outro.vida = Math.max(0, outro.vida - dano);
    this.enviar(deId, { t: "acerto", zona: zona, dano: dano, fatal: outro.vida === 0 });
    this.enviar(paraId, { t: "atingido", zona: zona, dano: dano });
    if (outro.vida === 0) {
      eu.vitorias++;
      s.vencedorRodada = deId;
      if (eu.vitorias >= META) {
        s.fase = "fim"; s.campeao = deId; s.fimEm = 0;
        eu.pronto = false; outro.pronto = false;
      } else {
        s.fase = "fimRodada"; s.fimEm = Date.now() + PAUSA_RODADA;
      }
      await this.agendar();
    }
    await this.salvar();
    this.difundir();
  }

  async alarm() {
    const s = this.s;
    if (!s) return;
    const agora = Date.now();
    this.conferir();
    // quem caiu e nao voltou no prazo perde a vaga
    let saiuAlguem = false;
    for (const k of Object.keys(s.j)) {
      if (s.j[k].fora && agora - s.j[k].fora >= GRACA - 60) { delete s.j[k]; saiuAlguem = true; }
    }
    const ids = Object.keys(s.j);
    if (ids.length === 0) {
      if (!s.vazioEm) s.vazioEm = agora;
      if (agora - s.vazioEm >= LIMPEZA - 60 && this.vivos().length === 0) {
        await this.ctx.storage.deleteAll();
        this.s = null;
        return;
      }
    } else if (saiuAlguem) {
      const estavaJogando = s.fase !== "espera";
      s.fase = "espera";
      this.zerar();
      for (const w of this.vivos()) { try { w.send(JSON.stringify({ t: "saiu", jogando: estavaJogando })); } catch (e) {} }
    }
    if (s.fase === "contagem" && agora >= s.fimEm - 100) {
      s.fase = "luta"; s.fimEm = 0;
    } else if (s.fase === "fimRodada" && agora >= s.fimEm - 100) {
      s.rodada++; s.vencedorRodada = 0;
      this.comecarContagem();
    }
    await this.salvar();
    await this.agendar();
    this.difundir();
  }

  async webSocketClose(ws, code, reason) {
    try { ws.close(1000, "tchau"); } catch (e) {}
    await this.caiu(ws);
  }

  async webSocketError(ws) {
    await this.caiu(ws);
  }

  // a conexao caiu: a vaga fica guardada por um prazo, para o jogador voltar
  async caiu(ws) {
    if (!this.s) return;
    const a = ws.deserializeAttachment();
    if (!a || !this.s.j[a.id]) return;
    this.conferir(ws);
    await this.salvar();
    await this.agendar();
    this.difundir(ws);
  }
}
