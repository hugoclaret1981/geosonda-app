import React, { useState, useEffect, useCallback } from "react";
import {
  LayoutDashboard, Plus, FileText, Droplets, Mountain, ClipboardList,
  Search, Printer, Save, ChevronDown, ChevronRight, MapPin, X, Check,
  AlertTriangle, Sun, CloudRain, Menu, Trash2, Layers, Compass, HardHat,
  Gauge, Box, PenLine, ArrowLeft, ShieldCheck
} from "lucide-react";

// ---------- Helpers ----------
const uid = () => Math.random().toString(36).slice(2, 10);
const num = (v) => (v === "" || v === undefined || v === null || isNaN(Number(v)) ? 0 : Number(v));
const fmt = (v, d = 2) => num(v).toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });

const formatCep = (v) => v.replace(/\D/g, "").slice(0, 8).replace(/^(\d{5})(\d)/, "$1-$2");

async function buscarEnderecoPorCep(cepDigits) {
  const res = await fetch(`https://viacep.com.br/ws/${cepDigits}/json/`);
  if (!res.ok) throw new Error("Falha na consulta ao CEP");
  const data = await res.json();
  if (data.erro) throw new Error("CEP não encontrado");
  return data;
}

// EPSG das zonas UTM SIRGAS2000 do hemisfério sul que cobrem o território brasileiro
const EPSG_SIRGAS2000_UTM_S = { 17: 31977, 18: 31978, 19: 31979, 20: 31980, 21: 31981, 22: 31982, 23: 31983, 24: 31984, 25: 31985 };

const formatCoord = (v) => v.toFixed(2).replace(".", ",");

// SIRGAS2000 e WGS84 compartilham o mesmo elipsoide (GRS80 ~ WGS84, diferença desprezível em campo),
// então a projeção UTM padrão pode ser aplicada diretamente às coordenadas vindas do geocoder.
function latLonToUTM(lat, lon) {
  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const k0 = 0.9996;
  const e2 = f * (2 - f);
  const e4 = e2 * e2;
  const e6 = e4 * e2;
  const ep2 = e2 / (1 - e2);

  const zone = Math.floor((lon + 180) / 6) + 1;
  const lonOrigin = (zone - 1) * 6 - 180 + 3;
  const latRad = (lat * Math.PI) / 180;
  const lonRad = (lon * Math.PI) / 180;
  const lonOriginRad = (lonOrigin * Math.PI) / 180;

  const sinLat = Math.sin(latRad);
  const N = a / Math.sqrt(1 - e2 * sinLat * sinLat);
  const T = Math.tan(latRad) ** 2;
  const C = ep2 * Math.cos(latRad) ** 2;
  const A = Math.cos(latRad) * (lonRad - lonOriginRad);

  const M =
    a *
    ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * latRad -
      ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * latRad) +
      ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * latRad) -
      ((35 * e6) / 3072) * Math.sin(6 * latRad));

  const easting =
    k0 *
      N *
      (A +
        ((1 - T + C) * A ** 3) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5) / 120) +
    500000.0;

  let northing =
    k0 *
    (M +
      N *
        Math.tan(latRad) *
        ((A * A) / 2 +
          ((5 - T + 9 * C + 4 * C * C) * A ** 4) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6) / 720));

  const hemisphere = lat < 0 ? "S" : "N";
  if (hemisphere === "S") northing += 10000000.0;

  return { zone, hemisphere, easting, northing };
}

async function geocodeEndereco(cepDigits, endereco) {
  try {
    const res = await fetch(`https://brasilapi.com.br/api/cep/v2/${cepDigits}`);
    if (res.ok) {
      const data = await res.json();
      const coords = data?.location?.coordinates;
      if (coords?.latitude && coords?.longitude) {
        return { lat: Number(coords.latitude), lon: Number(coords.longitude) };
      }
    }
  } catch (_) {
    // segue para o fallback abaixo
  }

  const query = [endereco.logradouro, endereco.bairro, endereco.localidade, endereco.uf, "Brasil"].filter(Boolean).join(", ");
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=br&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error("Falha ao consultar coordenadas");
  const results = await res.json();
  if (!results.length) throw new Error("Coordenadas não encontradas para este endereço");
  return { lat: Number(results[0].lat), lon: Number(results[0].lon) };
}

async function buscarElevacao(lat, lon) {
  try {
    const res = await fetch(`https://api.open-elevation.com/api/v1/lookup?locations=${lat},${lon}`);
    if (res.ok) {
      const data = await res.json();
      const elevation = data?.results?.[0]?.elevation;
      if (typeof elevation === "number") return elevation;
    }
  } catch (_) {
    // segue para o fallback abaixo
  }

  const res = await fetch(`https://api.opentopodata.org/v1/srtm30m?locations=${lat},${lon}`);
  if (!res.ok) throw new Error("Falha ao consultar a elevação");
  const data = await res.json();
  const elevation = data?.results?.[0]?.elevation;
  if (typeof elevation !== "number") throw new Error("Elevação não encontrada para este ponto");
  return elevation;
}

const DATUM_PADRAO = "SIRGAS 2000 / UTM 23S - EPSG:31983";

const FURO_VAZIO = () => ({
  id: uid(),
  cliente: "", projeto: "", furoNumero: "", cep: "", localizacao: "",
  coordX: "", coordY: "", coordZ: "", datum: DATUM_PADRAO,
  cotaBoca: "", amarracaoRN: "",
  acessos: "", licenciamento: "", interferencias: "", pocoPiloto: false,
  equipTipo: "Rotativa Hidráulica", torre: "", hastes: "", revestimentos: "", bomba: "",
  barrilete: "Duplo Livre NQ", coroa: "Diamantada Impregnada",
  rpm: "", pressaoCoroa: "", vazaoFluido: "", tipoFluido: "Água limpa",
  sptMartelo: "65 kg / queda livre 75 cm", amostrador: "Raymond 50,8mm ext / 34,9mm int",
  criteriosParalisacao: "30 golpes sem avanço (percussão) | avanço < 5 cm em 10 golpes sucessivos | penetração mínima em rocha sã",
  estratigrafia: "", litologiaRocha: "", grauAlteracao: "A2", grauCoerencia: "Coerente",
  ffm: "", descontinuidades: "", amostragem: "",
  naInicial: "", naEstabilizado: "", cotaPiezometrica: "",
  ensaiosLefranc: "", ensaiosLugeon: "", instrumentacao: "",
});

const BDS_VAZIO = (furoId = "") => ({
  id: uid(), furoId,
  data: new Date().toISOString().slice(0, 10), boletimNumero: "",
  sondaEquip: "", sondador: "", fiscal: "",
  horaInicio: "07:00", horaTermino: "17:00", clima: "Sol",
  profSolo: "", profRocha: "",
  L: "", R: "", RQDsoma: "",
  naInterceptado: "", naEstabFim: "",
  caixas: "", materiais: "",
  pausas: "", tamponamento: "", apr: false, pt: false, bacias: false,
  assinaturaSondador: "", assinaturaFiscal: "",
  observacoes: "",
});

// ---------- Storage (localStorage do navegador) ----------
async function loadAll() {
  try {
    const f = window.localStorage.getItem("geosonda:furos");
    const b = window.localStorage.getItem("geosonda:boletins");
    return {
      furos: f ? JSON.parse(f) : [],
      boletins: b ? JSON.parse(b) : [],
    };
  } catch {
    return { furos: [], boletins: [] };
  }
}
async function saveFuros(furos) {
  try { window.localStorage.setItem("geosonda:furos", JSON.stringify(furos)); } catch {}
}
async function saveBoletins(boletins) {
  try { window.localStorage.setItem("geosonda:boletins", JSON.stringify(boletins)); } catch {}
}

// ---------- UI atoms (Material) ----------
const Field = ({ label, children, hint, className = "" }) => (
  <label className={`block ${className}`}>
    <span className="block text-xs font-medium text-slate-500 mb-1 tracking-wide">{label}</span>
    {children}
    {hint && <span className="block text-[11px] text-slate-400 mt-1">{hint}</span>}
  </label>
);

const inputCls =
  "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100 placeholder:text-slate-300";

const Input = (props) => <input {...props} className={inputCls + " " + (props.className || "")} />;
const TextArea = (props) => <textarea {...props} className={inputCls + " min-h-[72px] resize-y " + (props.className || "")} />;

const Select = ({ children, ...props }) => (
  <select {...props} className={inputCls + " appearance-none bg-white"}>
    {children}
  </select>
);

const Card = ({ children, className = "" }) => (
  <div className={`bg-white rounded-xl border border-slate-200 shadow-sm ${className}`}>{children}</div>
);

const SectionHeader = ({ icon: Icon, title, subtitle, open, onToggle, tone = "blue" }) => {
  const tones = {
    blue: "bg-blue-50 text-blue-700",
    teal: "bg-teal-50 text-teal-700",
    amber: "bg-amber-50 text-amber-700",
    indigo: "bg-indigo-50 text-indigo-700",
  };
  return (
    <button
      onClick={onToggle}
      className="w-full flex items-center gap-3 px-5 py-4 text-left hover:bg-slate-50 transition rounded-t-xl"
    >
      <span className={`shrink-0 w-9 h-9 rounded-full grid place-items-center ${tones[tone]}`}>
        <Icon size={18} />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-semibold text-slate-800">{title}</span>
        {subtitle && <span className="block text-xs text-slate-400 truncate">{subtitle}</span>}
      </span>
      {open ? <ChevronDown size={18} className="text-slate-400" /> : <ChevronRight size={18} className="text-slate-400" />}
    </button>
  );
};

const Accordion = ({ icon, title, subtitle, tone, children, defaultOpen = false }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Card className="overflow-hidden">
      <SectionHeader icon={icon} title={title} subtitle={subtitle} open={open} onToggle={() => setOpen((o) => !o)} tone={tone} />
      {open && <div className="px-5 pb-5 pt-1 border-t border-slate-100 grid gap-4 sm:grid-cols-2">{children}</div>}
    </Card>
  );
};

const Chip = ({ active, onClick, children, icon: Icon }) => (
  <button
    onClick={onClick}
    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition ${
      active ? "bg-blue-600 text-white border-blue-600 shadow-sm" : "bg-white text-slate-600 border-slate-300 hover:border-blue-400"
    }`}
  >
    {Icon && <Icon size={14} />}
    {children}
  </button>
);

const Fab = ({ onClick, children, icon: Icon }) => (
  <button
    onClick={onClick}
    className="fixed bottom-6 right-6 z-30 flex items-center gap-2 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white px-5 py-3.5 rounded-2xl shadow-lg shadow-blue-600/30 transition font-medium text-sm"
  >
    <Icon size={20} />
    {children}
  </button>
);

// ---------- Boletim print view ----------
const BoletimPrint = ({ b, furo }) => {
  const total = num(b.profSolo) + num(b.profRocha);
  const rec = num(b.L) > 0 ? (num(b.R) / num(b.L)) * 100 : 0;
  const rqd = num(b.L) > 0 ? (num(b.RQDsoma) / num(b.L)) * 100 : 0;
  const line = "=".repeat(98);
  return (
    <div className="font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap bg-white text-slate-800 p-6 rounded-lg border border-slate-200 overflow-x-auto">
{line}
{"\n"}{"BOLETIM DIÁRIO DE SONDAGEM (BDS)".padStart(65, " ")}
{"\n"}{line}
{"\n"}Cliente: {(furo?.cliente || "—").padEnd(30)} Data: {b.data || "____-__-__"}  Boletim Nº: {b.boletimNumero || "—"}
{"\n"}Projeto / Obra: {(furo?.projeto || "—").padEnd(24)} Furo Nº: {(furo?.furoNumero || "—").padEnd(12)} Sonda/Equip.: {b.sondaEquip || "—"}
{"\n"}Localização: {(furo?.localizacao || "—").padEnd(27)} Coord. X (E): {(furo?.coordX || "—").padEnd(9)} Coord. Y (N): {furo?.coordY || "—"}
{"\n"}Cota da Boca (Z): {(furo?.cotaBoca || "—")} m{"       "}Inclinação / Azimute: 90° / - (Vertical)
{"\n"}Sondador: {(b.sondador || "—").padEnd(30)} Fiscal / Geólogo: {b.fiscal || "—"}
{"\n"}Horário de Trabalho: Início: {b.horaInicio || "--:--"}  Término: {b.horaTermino || "--:--"}  Condição Climática: {b.clima === "Sol" ? "[X] Sol  [ ] Chuva" : "[ ] Sol  [X] Chuva"}
{"\n"}{line}
{"\n\n"}RESUMO E FECHAMENTO DO BOLETIM
{"\n"}{"-".repeat(98)}
{"\n"}• Progresso do Dia: {fmt(total)} m perfurados (Solo: {fmt(b.profSolo)} m | Rocha: {fmt(b.profRocha)} m).
{"\n"}• Nível D'água: Interceptado a {b.naInterceptado || "—"} m | Estabilizado no fim do turno a {b.naEstabFim || "—"} m.
{"\n"}• Recuperação: {fmt(rec, 1)}%  |  RQD: {fmt(rqd, 1)}%  (L = {fmt(b.L)} m, R = {fmt(b.R)} m, Testemunho íntegro ≥10cm = {fmt(b.RQDsoma)} m)
{"\n"}• Caixas de Testemunhos Utilizadas: {b.caixas || "—"}
{"\n"}• Material Consumido: {b.materiais || "—"}
{"\n"}• Observações: {b.observacoes || "—"}
{"\n\n"}{line}
{"\n\n"}Assinatura do Sondador: ______________________    Assinatura do Fiscal/Geólogo: ______________________
{"\n"}{(b.assinaturaSondador || "").padEnd(30)}{(b.assinaturaFiscal || "")}
    </div>
  );
};

// ---------- Dashboard ----------
const Dashboard = ({ furos, boletins, onNovoFuro, onNovoBoletim, onGoto }) => {
  const totalM = boletins.reduce((s, b) => s + num(b.profSolo) + num(b.profRocha), 0);
  const stats = [
    { label: "Furos cadastrados", value: furos.length, icon: Mountain, tone: "bg-blue-600" },
    { label: "Boletins (BDS) lançados", value: boletins.length, icon: ClipboardList, tone: "bg-teal-600" },
    { label: "Metros perfurados (total)", value: `${fmt(totalM)} m`, icon: Gauge, tone: "bg-amber-600" },
  ];
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        {stats.map((s) => (
          <Card key={s.label} className="p-5 flex items-center gap-4">
            <span className={`w-12 h-12 rounded-xl ${s.tone} text-white grid place-items-center shadow-sm`}>
              <s.icon size={22} />
            </span>
            <div>
              <div className="text-2xl font-semibold text-slate-800">{s.value}</div>
              <div className="text-xs text-slate-500">{s.label}</div>
            </div>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-800">Furos recentes</h3>
            <button onClick={onNovoFuro} className="text-xs font-medium text-blue-600 hover:underline flex items-center gap-1">
              <Plus size={14} /> Novo furo
            </button>
          </div>
          {furos.length === 0 ? (
            <p className="text-sm text-slate-400 py-6 text-center">Nenhum furo cadastrado ainda.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {furos.slice(0, 5).map((f) => (
                <li key={f.id} className="py-2.5 flex items-center justify-between">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-700 truncate">{f.furoNumero || "Furo sem número"} — {f.projeto || "Projeto"}</div>
                    <div className="text-xs text-slate-400 truncate">{f.cliente || "Cliente não informado"}</div>
                  </div>
                  <button onClick={() => onGoto(f.id)} className="text-xs text-blue-600 hover:underline shrink-0 ml-3">Abrir</button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-800">Boletins recentes</h3>
            <button onClick={onNovoBoletim} className="text-xs font-medium text-teal-600 hover:underline flex items-center gap-1">
              <Plus size={14} /> Novo BDS
            </button>
          </div>
          {boletins.length === 0 ? (
            <p className="text-sm text-slate-400 py-6 text-center">Nenhum boletim lançado ainda.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {boletins.slice(0, 5).map((b) => (
                <li key={b.id} className="py-2.5 flex items-center justify-between">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-700 truncate">Boletim {b.boletimNumero || "s/nº"} — {b.data}</div>
                    <div className="text-xs text-slate-400 truncate">{fmt(num(b.profSolo) + num(b.profRocha))} m perfurados</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
};

// ---------- Furo Form ----------
const FuroForm = ({ furo, onChange, onSave, onDelete, saved }) => {
  const set = (k) => (e) => onChange({ ...furo, [k]: e?.target ? (e.target.type === "checkbox" ? e.target.checked : e.target.value) : e });

  const [cepStatus, setCepStatus] = useState("idle"); // idle | loading | success | error
  const [cepMsg, setCepMsg] = useState("");

  const buscarCep = async (digits, base) => {
    setCepStatus("loading");
    setCepMsg("Buscando endereço…");
    try {
      const data = await buscarEnderecoPorCep(digits);
      const partes = [data.logradouro, data.bairro, [data.localidade, data.uf].filter(Boolean).join(" - ")].filter(Boolean);
      let next = { ...base, localizacao: partes.join(", ") };
      onChange(next);
      setCepMsg("Endereço encontrado. Buscando coordenadas…");

      try {
        const { lat, lon } = await geocodeEndereco(digits, data);
        const { zone, hemisphere, easting, northing } = latLonToUTM(lat, lon);
        const epsg = hemisphere === "S" ? EPSG_SIRGAS2000_UTM_S[zone] : null;
        next = {
          ...next,
          coordX: formatCoord(easting),
          coordY: formatCoord(northing),
          datum: `SIRGAS 2000 / UTM ${zone}${hemisphere}${epsg ? ` - EPSG:${epsg}` : ""}`,
        };
        onChange(next);
        setCepMsg("Coordenadas encontradas. Buscando cota (altitude)…");

        try {
          const elevacao = await buscarElevacao(lat, lon);
          next = { ...next, cotaBoca: formatCoord(elevacao) };
          onChange(next);
          setCepStatus("success");
          setCepMsg("Endereço, coordenadas (UTM) e cota estimados automaticamente pelo CEP.");
        } catch (elevErr) {
          setCepStatus("success");
          setCepMsg("Endereço e coordenadas preenchidos pelo CEP. Cota não localizada — preencha manualmente.");
        }
      } catch (geoErr) {
        setCepStatus("success");
        setCepMsg("Endereço preenchido pelo CEP. Coordenadas não localizadas — preencha manualmente.");
      }
    } catch (err) {
      setCepStatus("error");
      setCepMsg(err.message || "Não foi possível buscar o CEP.");
    }
  };

  const handleCepChange = (e) => {
    const formatted = formatCep(e.target.value);
    const next = { ...furo, cep: formatted };
    onChange(next);
    const digits = formatted.replace(/\D/g, "");
    if (digits.length === 8) {
      buscarCep(digits, next);
    } else {
      setCepStatus("idle");
      setCepMsg("");
    }
  };

  return (
    <div className="space-y-4 pb-24">
      <Accordion icon={Compass} title="1. Planejamento prévio e logística" tone="blue" defaultOpen
        subtitle="Locação, topografia, acessos, licenciamento e interferências">
        <Field label="Cliente"><Input value={furo.cliente} onChange={set("cliente")} placeholder="Ex: Construtora Alfa" /></Field>
        <Field label="Projeto / Obra"><Input value={furo.projeto} onChange={set("projeto")} placeholder="Ex: Edifício Horizonte" /></Field>
        <Field label="Furo Nº"><Input value={furo.furoNumero} onChange={set("furoNumero")} placeholder="Ex: SP-01" /></Field>
        <Field label="CEP">
          <Input value={furo.cep} onChange={handleCepChange} placeholder="Ex: 01310-100" inputMode="numeric" maxLength={9} />
          {cepMsg && (
            <span className={`block text-[11px] mt-1 ${cepStatus === "error" ? "text-red-500" : cepStatus === "success" ? "text-teal-600" : "text-slate-400"}`}>
              {cepMsg}
            </span>
          )}
        </Field>
        <Field label="Localização" hint="Preenchido automaticamente pelo CEP; pode ajustar o complemento manualmente">
          <Input value={furo.localizacao} onChange={set("localizacao")} placeholder="Endereço / praça de sondagem" />
        </Field>
        <Field label="Coordenada X (E)" hint="Estimada pelo CEP (UTM); ajuste com o levantamento topográfico real"><Input value={furo.coordX} onChange={set("coordX")} placeholder="Ex: 351240,55" /></Field>
        <Field label="Coordenada Y (N)" hint="Estimada pelo CEP (UTM); ajuste com o levantamento topográfico real"><Input value={furo.coordY} onChange={set("coordY")} placeholder="Ex: 7394521,10" /></Field>
        <Field label="Cota da boca (Z)" hint="Estimada pelo CEP (altitude do terreno); ajuste com o nivelamento topográfico real"><Input value={furo.cotaBoca} onChange={set("cotaBoca")} placeholder="Ex: 742,30" /></Field>
        <Field label="Datum / SRC"><Input value={furo.datum} onChange={set("datum")} /></Field>
        <Field label="Amarração topográfica (RN)" className="sm:col-span-2"><Input value={furo.amarracaoRN} onChange={set("amarracaoRN")} placeholder="Marco de referência utilizado" /></Field>
        <Field label="Acessos e infraestrutura" className="sm:col-span-2"><TextArea value={furo.acessos} onChange={set("acessos")} placeholder="Picadas, estradas de acesso, terraplenagem, logística de água/lodo" /></Field>
        <Field label="Licenciamento ambiental" className="sm:col-span-2"><TextArea value={furo.licenciamento} onChange={set("licenciamento")} placeholder="Supressão vegetal, intervenção em APP, outorga de água" /></Field>
        <Field label="Interferências subterrâneas" className="sm:col-span-2"><TextArea value={furo.interferencias} onChange={set("interferencias")} placeholder="Redes de gás, água, esgoto, energia, fibra óptica" /></Field>
        <div className="sm:col-span-2 flex items-center gap-2">
          <input type="checkbox" id="pocoPiloto" checked={furo.pocoPiloto} onChange={set("pocoPiloto")} className="w-4 h-4 accent-blue-600" />
          <label htmlFor="pocoPiloto" className="text-sm text-slate-600">Poço piloto manual executado (1,0–1,5 m antes do maquinário)</label>
        </div>
      </Accordion>

      <Accordion icon={HardHat} title="2. Execução da perfuração" tone="indigo"
        subtitle="Equipamentos, barrilete/coroa, avanço e critérios de SPT">
        <Field label="Tipo de sonda">
          <Select value={furo.equipTipo} onChange={set("equipTipo")}>
            <option>Percussão</option><option>Mecânica</option><option>Rotativa Hidráulica</option>
          </Select>
        </Field>
        <Field label="Torre / guincho / hastes"><Input value={furo.torre} onChange={set("torre")} /></Field>
        <Field label="Revestimentos"><Input value={furo.revestimentos} onChange={set("revestimentos")} /></Field>
        <Field label="Bomba d'água"><Input value={furo.bomba} onChange={set("bomba")} /></Field>
        <Field label="Tipo de barrilete">
          <Select value={furo.barrilete} onChange={set("barrilete")}>
            <option>Simples</option><option>Duplo Livre BMLC</option><option>Duplo Livre NQ</option><option>Duplo Livre HQ</option><option>Triplo NWD4</option>
          </Select>
        </Field>
        <Field label="Tipo de coroa">
          <Select value={furo.coroa} onChange={set("coroa")}>
            <option>Diamantada Impregnada</option><option>Vídia</option><option>Surface Set</option>
          </Select>
        </Field>
        <Field label="Rotação (RPM)"><Input value={furo.rpm} onChange={set("rpm")} /></Field>
        <Field label="Pressão sobre a coroa"><Input value={furo.pressaoCoroa} onChange={set("pressaoCoroa")} /></Field>
        <Field label="Vazão / pressão do fluido"><Input value={furo.vazaoFluido} onChange={set("vazaoFluido")} /></Field>
        <Field label="Tipo de fluido de injeção">
          <Select value={furo.tipoFluido} onChange={set("tipoFluido")}>
            <option>Água limpa</option><option>Bentonita</option><option>Polímero</option>
          </Select>
        </Field>
        <Field label="Martelo SPT"><Input value={furo.sptMartelo} onChange={set("sptMartelo")} /></Field>
        <Field label="Amostrador padrão"><Input value={furo.amostrador} onChange={set("amostrador")} /></Field>
        <Field label="Critérios de paralisação / impenetrável" className="sm:col-span-2"><TextArea value={furo.criteriosParalisacao} onChange={set("criteriosParalisacao")} /></Field>
      </Accordion>

      <Accordion icon={Layers} title="3. Registro geológico-geotécnico e amostragem" tone="amber"
        subtitle="Estratigrafia, litologia, RQD, descontinuidades e amostragem">
        <Field label="Estratigrafia do terreno (solo)" className="sm:col-span-2"><TextArea value={furo.estratigrafia} onChange={set("estratigrafia")} placeholder="Cor, granulometria, consistência/compacidade, plasticidade, matéria orgânica ou pedregulhos" /></Field>
        <Field label="Descrição litológica da rocha" className="sm:col-span-2"><TextArea value={furo.litologiaRocha} onChange={set("litologiaRocha")} placeholder="Tipo de rocha, resistência ao martelo geológico" /></Field>
        <Field label="Grau de alteração">
          <Select value={furo.grauAlteracao} onChange={set("grauAlteracao")}>
            <option>A1</option><option>A2</option><option>A3</option><option>A4</option><option>A5</option>
          </Select>
        </Field>
        <Field label="Grau de coerência">
          <Select value={furo.grauCoerencia} onChange={set("grauCoerencia")}>
            <option>Coerente</option><option>Medianamente coerente</option><option>Pouco coerente</option><option>Incoerente</option>
          </Select>
        </Field>
        <Field label="Frequência de fraturas (FF/m)"><Input value={furo.ffm} onChange={set("ffm")} /></Field>
        <Field label="Descontinuidades" className="sm:col-span-2"><TextArea value={furo.descontinuidades} onChange={set("descontinuidades")} placeholder="Famílias, atitude/inclinação, rugosidade, abertura e preenchimento" /></Field>
        <Field label="Amostragem e preservação" className="sm:col-span-2"><TextArea value={furo.amostragem} onChange={set("amostragem")} placeholder="Amostras indeformadas, caixas de testemunho, registro fotográfico" /></Field>
      </Accordion>

      <Accordion icon={Droplets} title="4. Hidrogeologia e ensaios in situ" tone="teal"
        subtitle="Nível d'água, permeabilidade e instrumentação">
        <Field label="N.A. inicial (interceptação)"><Input value={furo.naInicial} onChange={set("naInicial")} placeholder="m" /></Field>
        <Field label="N.A. estabilizado (≥24h)"><Input value={furo.naEstabilizado} onChange={set("naEstabilizado")} placeholder="m" /></Field>
        <Field label="Cota piezométrica" className="sm:col-span-2"><Input value={furo.cotaPiezometrica} onChange={set("cotaPiezometrica")} placeholder="Caso haja artesianismo" /></Field>
        <Field label="Ensaios de permeabilidade (Lefranc)" className="sm:col-span-2"><TextArea value={furo.ensaiosLefranc} onChange={set("ensaiosLefranc")} /></Field>
        <Field label="Ensaios de perda d'água (Lugeon)" className="sm:col-span-2"><TextArea value={furo.ensaiosLugeon} onChange={set("ensaiosLugeon")} /></Field>
        <Field label="Instrumentação instalada" className="sm:col-span-2"><TextArea value={furo.instrumentacao} onChange={set("instrumentacao")} placeholder="Piezômetro Casagrande, standpipe, inclinômetro" /></Field>
      </Accordion>

      <div className="flex items-center gap-3 pt-1">
        <button onClick={onSave} className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2.5 rounded-lg shadow-sm transition">
          <Save size={16} /> {saved ? "Salvo" : "Salvar furo"}
        </button>
        <button onClick={onDelete} className="flex items-center gap-2 text-red-600 hover:bg-red-50 text-sm font-medium px-4 py-2.5 rounded-lg transition">
          <Trash2 size={16} /> Excluir furo
        </button>
      </div>
    </div>
  );
};

// ---------- BDS Form ----------
const BoletimForm = ({ b, furo, furos, onChange, onFuroChange, onSave, onDelete, saved }) => {
  const set = (k) => (e) => onChange({ ...b, [k]: e?.target ? (e.target.type === "checkbox" ? e.target.checked : e.target.value) : e });
  const [showPrint, setShowPrint] = useState(false);

  return (
    <div className="space-y-4 pb-24">
      <Card className="p-5 grid gap-4 sm:grid-cols-2">
        <Field label="Furo vinculado" className="sm:col-span-2">
          <Select value={b.furoId} onChange={(e) => onFuroChange(e.target.value)}>
            <option value="">Selecione um furo…</option>
            {furos.map((f) => (
              <option key={f.id} value={f.id}>{f.furoNumero || "Furo sem número"} — {f.projeto || "Projeto"}</option>
            ))}
          </Select>
        </Field>
        <Field label="Data"><Input type="date" value={b.data} onChange={set("data")} /></Field>
        <Field label="Boletim Nº"><Input value={b.boletimNumero} onChange={set("boletimNumero")} placeholder="Ex: 014" /></Field>
        <Field label="Sonda / Equip."><Input value={b.sondaEquip} onChange={set("sondaEquip")} /></Field>
        <Field label="Sondador"><Input value={b.sondador} onChange={set("sondador")} /></Field>
        <Field label="Fiscal / Geólogo"><Input value={b.fiscal} onChange={set("fiscal")} /></Field>
        <Field label="Horário — Início"><Input type="time" value={b.horaInicio} onChange={set("horaInicio")} /></Field>
        <Field label="Horário — Término"><Input type="time" value={b.horaTermino} onChange={set("horaTermino")} /></Field>
        <Field label="Condição climática" className="sm:col-span-2">
          <div className="flex gap-2 pt-0.5">
            <Chip icon={Sun} active={b.clima === "Sol"} onClick={() => onChange({ ...b, clima: "Sol" })}>Sol</Chip>
            <Chip icon={CloudRain} active={b.clima === "Chuva"} onClick={() => onChange({ ...b, clima: "Chuva" })}>Chuva</Chip>
          </div>
        </Field>
      </Card>

      <Accordion icon={Gauge} title="Avanço, recuperação e RQD" tone="blue" defaultOpen
        subtitle="Cálculo automático a partir de L (avanço), R (recuperado) e testemunho íntegro">
        <Field label="Progresso — Solo (m)"><Input value={b.profSolo} onChange={set("profSolo")} placeholder="Ex: 3,45" /></Field>
        <Field label="Progresso — Rocha (m)"><Input value={b.profRocha} onChange={set("profRocha")} placeholder="Ex: 3,00" /></Field>
        <Field label="Comprimento da manobra — L (m)"><Input value={b.L} onChange={set("L")} /></Field>
        <Field label="Testemunho recuperado — R (m)"><Input value={b.R} onChange={set("R")} /></Field>
        <Field label="Soma pedaços íntegros ≥10cm (m)" className="sm:col-span-2"><Input value={b.RQDsoma} onChange={set("RQDsoma")} /></Field>
        <div className="sm:col-span-2 grid grid-cols-2 gap-3 pt-1">
          <div className="rounded-lg bg-blue-50 px-4 py-3">
            <div className="text-[11px] text-blue-500 font-medium">Recuperação</div>
            <div className="text-xl font-semibold text-blue-700">{num(b.L) > 0 ? fmt((num(b.R) / num(b.L)) * 100, 1) : "0,0"}%</div>
          </div>
          <div className="rounded-lg bg-amber-50 px-4 py-3">
            <div className="text-[11px] text-amber-600 font-medium">RQD</div>
            <div className="text-xl font-semibold text-amber-700">{num(b.L) > 0 ? fmt((num(b.RQDsoma) / num(b.L)) * 100, 1) : "0,0"}%</div>
          </div>
        </div>
      </Accordion>

      <Accordion icon={Droplets} title="Nível d'água, caixas e materiais" tone="teal" defaultOpen>
        <Field label="N.A. interceptado (m)"><Input value={b.naInterceptado} onChange={set("naInterceptado")} placeholder="Ex: 2,30" /></Field>
        <Field label="N.A. estabilizado no fim do turno (m)"><Input value={b.naEstabFim} onChange={set("naEstabFim")} placeholder="Ex: 2,10" /></Field>
        <Field label="Caixas de testemunhos utilizadas" className="sm:col-span-2"><Input value={b.caixas} onChange={set("caixas")} placeholder="Ex: Caixa 01 (3,45 m a 6,45 m)" /></Field>
        <Field label="Material consumido" className="sm:col-span-2"><TextArea value={b.materiais} onChange={set("materiais")} placeholder="Ex: 1× Coroa Diamantada NQ, 50 L Diesel, 2 kg Graxa grafitada" /></Field>
      </Accordion>

      <Accordion icon={ShieldCheck} title="Controle de qualidade, SMS e finalização" tone="indigo">
        <Field label="Pausas operacionais / perdas de fluido" className="sm:col-span-2"><TextArea value={b.pausas} onChange={set("pausas")} /></Field>
        <Field label="Tamponamento do furo (se aplicável)" className="sm:col-span-2"><TextArea value={b.tamponamento} onChange={set("tamponamento")} placeholder="Calda de cimento/bentonita" /></Field>
        <div className="sm:col-span-2 flex flex-wrap gap-4 pt-1">
          <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={b.apr} onChange={set("apr")} className="w-4 h-4 accent-blue-600" /> APR realizada</label>
          <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={b.pt} onChange={set("pt")} className="w-4 h-4 accent-blue-600" /> Permissão de Trabalho (PT)</label>
          <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={b.bacias} onChange={set("bacias")} className="w-4 h-4 accent-blue-600" /> Bacias de contenção em uso</label>
        </div>
      </Accordion>

      <Accordion icon={PenLine} title="Observações e assinaturas" tone="amber" defaultOpen>
        <Field label="Observações" className="sm:col-span-2"><TextArea value={b.observacoes} onChange={set("observacoes")} /></Field>
        <Field label="Assinatura do sondador (nome)"><Input value={b.assinaturaSondador} onChange={set("assinaturaSondador")} /></Field>
        <Field label="Assinatura do fiscal/geólogo (nome)"><Input value={b.assinaturaFiscal} onChange={set("assinaturaFiscal")} /></Field>
      </Accordion>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button onClick={onSave} className="flex items-center gap-2 bg-teal-600 hover:bg-teal-700 text-white text-sm font-medium px-4 py-2.5 rounded-lg shadow-sm transition">
          <Save size={16} /> {saved ? "Salvo" : "Salvar boletim"}
        </button>
        <button onClick={() => setShowPrint((v) => !v)} className="flex items-center gap-2 bg-white border border-slate-300 hover:border-blue-400 text-slate-700 text-sm font-medium px-4 py-2.5 rounded-lg transition">
          <Printer size={16} /> {showPrint ? "Ocultar impressão" : "Ver boletim para impressão"}
        </button>
        <button onClick={onDelete} className="flex items-center gap-2 text-red-600 hover:bg-red-50 text-sm font-medium px-4 py-2.5 rounded-lg transition">
          <Trash2 size={16} /> Excluir
        </button>
      </div>

      {showPrint && <BoletimPrint b={b} furo={furo} />}
    </div>
  );
};

// ---------- History ----------
const Historico = ({ boletins, furos, onOpen }) => (
  <div className="space-y-3">
    {boletins.length === 0 && <p className="text-sm text-slate-400 text-center py-10">Nenhum boletim lançado ainda.</p>}
    {boletins.map((b) => {
      const f = furos.find((x) => x.id === b.furoId);
      const total = num(b.profSolo) + num(b.profRocha);
      return (
        <Card key={b.id} className="p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-800">Boletim {b.boletimNumero || "s/nº"} · {b.data}</div>
            <div className="text-xs text-slate-500 truncate">{f ? `${f.furoNumero} — ${f.projeto}` : "Furo não vinculado"} · {fmt(total)} m perfurados</div>
          </div>
          <button onClick={() => onOpen(b.id)} className="text-xs font-medium text-blue-600 hover:underline shrink-0">Abrir</button>
        </Card>
      );
    })}
  </div>
);

// ---------- App shell ----------
const NAV = [
  { id: "dashboard", label: "Painel", icon: LayoutDashboard },
  { id: "furo", label: "Furo", icon: Mountain },
  { id: "bds", label: "Boletim (BDS)", icon: ClipboardList },
  { id: "historico", label: "Histórico", icon: FileText },
];

export default function App() {
  const [furos, setFuros] = useState([]);
  const [boletins, setBoletins] = useState([]);
  const [view, setView] = useState("dashboard");
  const [activeFuroId, setActiveFuroId] = useState(null);
  const [activeBoletimId, setActiveBoletimId] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [savedPulse, setSavedPulse] = useState("");

  useEffect(() => {
    loadAll().then(({ furos, boletins }) => {
      setFuros(furos);
      setBoletins(boletins);
      setLoaded(true);
    });
  }, []);

  const flashSaved = (key) => {
    setSavedPulse(key);
    setTimeout(() => setSavedPulse(""), 1400);
  };

  const activeFuro = furos.find((f) => f.id === activeFuroId) || null;
  const activeBoletim = boletins.find((b) => b.id === activeBoletimId) || null;
  const boletimFuro = activeBoletim ? furos.find((f) => f.id === activeBoletim.furoId) : null;

  const novoFuro = () => {
    const f = FURO_VAZIO();
    setFuros((prev) => [f, ...prev]);
    setActiveFuroId(f.id);
    setView("furo");
    setDrawerOpen(false);
  };

  const novoBoletim = (furoId = "") => {
    const b = BDS_VAZIO(furoId);
    setBoletins((prev) => [b, ...prev]);
    setActiveBoletimId(b.id);
    setView("bds");
    setDrawerOpen(false);
  };

  const updateFuro = (updated) => setFuros((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
  const updateBoletim = (updated) => setBoletins((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));

  const persistFuros = async (list) => { await saveFuros(list); flashSaved("furo"); };
  const persistBoletins = async (list) => { await saveBoletins(list); flashSaved("bds"); };

  const goto = (id) => {
    setActiveFuroId(id);
    setView("furo");
  };

  const openBoletim = (id) => {
    setActiveBoletimId(id);
    setView("bds");
  };

  let content;
  if (!loaded) {
    content = <div className="py-24 text-center text-sm text-slate-400">Carregando dados salvos…</div>;
  } else if (view === "dashboard") {
    content = <Dashboard furos={furos} boletins={boletins} onNovoFuro={novoFuro} onNovoBoletim={() => novoBoletim()} onGoto={goto} />;
  } else if (view === "furo") {
    if (!activeFuro) {
      content = (
        <div className="space-y-4">
          <p className="text-sm text-slate-500">Selecione um furo ou cadastre um novo.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {furos.map((f) => (
              <Card key={f.id} className="p-4 cursor-pointer hover:border-blue-300 transition" onClick={() => setActiveFuroId(f.id)}>
                <div className="text-sm font-semibold text-slate-800">{f.furoNumero || "Furo sem número"}</div>
                <div className="text-xs text-slate-500">{f.projeto || "—"} · {f.cliente || "—"}</div>
              </Card>
            ))}
            <button onClick={novoFuro} className="border-2 border-dashed border-slate-300 hover:border-blue-400 rounded-xl p-4 flex items-center justify-center gap-2 text-sm text-slate-500 hover:text-blue-600 transition">
              <Plus size={16} /> Novo furo
            </button>
          </div>
        </div>
      );
    } else {
      content = (
        <FuroForm
          furo={activeFuro}
          onChange={updateFuro}
          onSave={() => persistFuros(furos)}
          onDelete={() => {
            const remaining = furos.filter((f) => f.id !== activeFuro.id);
            setFuros(remaining);
            saveFuros(remaining);
            setActiveFuroId(null);
          }}
          saved={savedPulse === "furo"}
        />
      );
    }
  } else if (view === "bds") {
    if (!activeBoletim) {
      content = (
        <div className="space-y-4">
          <p className="text-sm text-slate-500">Selecione um boletim ou lance um novo.</p>
          <button onClick={() => novoBoletim()} className="flex items-center gap-2 bg-teal-600 hover:bg-teal-700 text-white text-sm font-medium px-4 py-2.5 rounded-lg shadow-sm transition">
            <Plus size={16} /> Novo boletim diário
          </button>
        </div>
      );
    } else {
      content = (
        <BoletimForm
          b={activeBoletim}
          furo={boletimFuro}
          furos={furos}
          onChange={updateBoletim}
          onFuroChange={(furoId) => updateBoletim({ ...activeBoletim, furoId })}
          onSave={() => persistBoletins(boletins)}
          onDelete={() => {
            const remaining = boletins.filter((b) => b.id !== activeBoletim.id);
            setBoletins(remaining);
            saveBoletins(remaining);
            setActiveBoletimId(null);
          }}
          saved={savedPulse === "bds"}
        />
      );
    }
  } else if (view === "historico") {
    content = <Historico boletins={boletins} furos={furos} onOpen={openBoletim} />;
  }

  const titleMap = { dashboard: "Painel geral", furo: "Cadastro de furo", bds: "Boletim Diário de Sondagem", historico: "Histórico de boletins" };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800" style={{ fontFamily: "Roboto, 'Segoe UI', Arial, sans-serif" }}>
      {/* Top App Bar */}
      <header className="sticky top-0 z-20 bg-blue-700 text-white shadow-md">
        <div className="flex items-center gap-3 px-4 h-16 max-w-6xl mx-auto">
          <button className="md:hidden p-2 -ml-2 rounded-full hover:bg-white/10" onClick={() => setDrawerOpen((v) => !v)}>
            <Menu size={22} />
          </button>
          <Mountain size={22} className="hidden sm:block" />
          <div className="flex-1 min-w-0">
            <div className="text-base font-semibold leading-tight truncate">GeoSonda</div>
            <div className="text-[11px] text-blue-100 leading-tight truncate">{titleMap[view]}</div>
          </div>
          <button onClick={() => novoBoletim()} className="hidden sm:flex items-center gap-1.5 bg-white/15 hover:bg-white/25 text-white text-xs font-medium px-3 py-2 rounded-lg transition">
            <Plus size={15} /> Novo BDS
          </button>
        </div>
      </header>

      <div className="max-w-6xl mx-auto md:flex">
        {/* Side nav (desktop) */}
        <nav className="hidden md:block w-56 shrink-0 py-6 pr-4">
          <ul className="space-y-1 sticky top-20">
            {NAV.map((n) => (
              <li key={n.id}>
                <button
                  onClick={() => setView(n.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition ${
                    view === n.id ? "bg-blue-100 text-blue-700" : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <n.icon size={18} />
                  {n.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        {/* Drawer (mobile) */}
        {drawerOpen && (
          <div className="fixed inset-0 z-40 md:hidden">
            <div className="absolute inset-0 bg-black/40" onClick={() => setDrawerOpen(false)} />
            <div className="absolute left-0 top-0 bottom-0 w-72 bg-white shadow-xl p-4">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2 text-blue-700 font-semibold"><Mountain size={20} /> GeoSonda</div>
                <button onClick={() => setDrawerOpen(false)} className="p-1.5 rounded-full hover:bg-slate-100"><X size={18} /></button>
              </div>
              <ul className="space-y-1">
                {NAV.map((n) => (
                  <li key={n.id}>
                    <button
                      onClick={() => { setView(n.id); setDrawerOpen(false); }}
                      className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition ${
                        view === n.id ? "bg-blue-100 text-blue-700" : "text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      <n.icon size={18} />
                      {n.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {/* Main content */}
        <main className="flex-1 min-w-0 px-4 py-6 pb-28 md:pb-10">
          {view === "furo" && activeFuro && (
            <button onClick={() => setActiveFuroId(null)} className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-blue-600 mb-3">
              <ArrowLeft size={14} /> Voltar para furos
            </button>
          )}
          {view === "bds" && activeBoletim && (
            <button onClick={() => setActiveBoletimId(null)} className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-blue-600 mb-3">
              <ArrowLeft size={14} /> Voltar para boletins
            </button>
          )}
          {content}
        </main>
      </div>

      {/* Bottom nav (mobile) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-20 bg-white border-t border-slate-200 shadow-[0_-2px_8px_rgba(0,0,0,0.04)]">
        <ul className="grid grid-cols-4">
          {NAV.map((n) => (
            <li key={n.id}>
              <button
                onClick={() => setView(n.id)}
                className={`w-full flex flex-col items-center gap-0.5 py-2.5 text-[10.5px] font-medium transition ${
                  view === n.id ? "text-blue-700" : "text-slate-400"
                }`}
              >
                <n.icon size={19} />
                {n.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
