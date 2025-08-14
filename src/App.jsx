import React, { useMemo, useState } from "react";

const g0 = 9.80665;
const toNum = (v, fb = 0) => (Number.isFinite(+v) ? +v : fb);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

function isaAtm(alt_m) {
  const R = 287.05; const gamma = 1.4;
  let T, P;
  if (alt_m <= 11000) { const T0 = 288.15; const a = -0.0065; T = T0 + a*alt_m; P = 101325*Math.pow(T/T0, -g0/(a*R)); }
  else { const T11 = 216.65; const P11 = 22632.06; T = T11; P = P11*Math.exp(-g0*(alt_m-11000)/(R*T)); }
  const a0 = Math.sqrt(gamma * 287.05 * T);
  const rho = P / (287.05 * T);
  return { T, P, a0, rho };
}

function totalsFromMach(T, P, M, gamma) {
  const tau = 1 + ((gamma - 1)/2)*M*M; const Tt = T*tau; const Pt = P*Math.pow(tau, gamma/(gamma-1));
  return { Tt, Pt };
}

function compressor(Tt2, Pt2, pi_c, eta_c, gamma, cp) {
  const Tt3s = Tt2*Math.pow(pi_c, (gamma-1)/gamma);
  const Tt3 = Tt2 + (Tt3s - Tt2)/eta_c; const Pt3 = Pt2*pi_c; const w_c = cp*(Tt3 - Tt2);
  return { Tt3, Pt3, w_c, Tt3s };
}

function combustor(Tt3, Pt3, Tt4, eta_b, dPcc_ratio) { const Pt4 = Pt3*(1 - dPcc_ratio); return { Tt4, Pt4 }; }

function turbine(Tt4, Pt4, w_c, eta_t, eta_m, gamma, cp) {
  const w_t_needed = w_c/eta_m; const dT_t = w_t_needed/(eta_t*cp);
  const Tt5 = Tt4 - dT_t; const pi_t_is = Math.pow(Tt5/Tt4, gamma/(gamma-1));
  const Pt5 = Pt4*0.97*pi_t_is; return { Tt5, Pt5, w_t: w_t_needed };
}

function nozzleIdeal(Tt5, Pt5, Pa, gamma, R) {
  const Pcrit = Pt5*Math.pow(2/(gamma+1), gamma/(gamma-1));
  const choked = Pcrit > Pa; let Me, Te, Pe, Ve;
  if (choked) { const Te_star = Tt5*2/(gamma+1); const a_star = Math.sqrt(gamma*R*Te_star); Ve = a_star; Pe = Pcrit; Te = Te_star; Me = 1; }
  else { const tau = Math.pow(Pa/Pt5, (gamma-1)/gamma); const Te_calc = Tt5*tau; const M2 = Math.max(0, 2*(Tt5/Te_calc - 1)/(gamma-1)); Me = Math.sqrt(M2); const ae = Math.sqrt(gamma*R*Te_calc); Ve = Me*ae; Te = Te_calc; Pe = Pa; }
  return { choked, Me, Te, Pe, Ve };
}

const defaults = {
  alt_m: 10500,
  V0_kmh: 800,
  D_in_m: 0.48,
  gamma: 1.35,
  R: 287.05,
  cp: 1150,
  pi_d: 0.9,
  pi_c: 8,
  eta_c: 0.85,
  dPcc_pct: 0.20,
  eta_b: 0.98,
  eta_t: 0.85,
  eta_m: 0.70,
  eta_n: 0.96, // eficiencia tobera
  LHV: 43_000_000,
  Tt4: 1050 + 273.15,
};

function ExportCSV({ rows, name }) {
  const download = () => { if (!rows?.length) return; const headers = Object.keys(rows[0]); const csv = [headers.join(",")].concat(rows.map(r=>headers.map(h=>r[h]).join(","))).join("\n"); const blob = new Blob([csv], {type:"text/csv;charset=utf-8;"}); const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = `${name||"tabla"}.csv`; a.click(); URL.revokeObjectURL(url); };
  return <button className="px-4 py-2 rounded-2xl border shadow hover:shadow-md" onClick={download}>Exportar CSV</button>;
}

export default function App(){
  const [p, setP] = useState(defaults);
  const atm = useMemo(()=> isaAtm(p.alt_m), [p.alt_m]);
  const V0 = p.V0_kmh/3.6; const M0 = clamp(V0/atm.a0, 0, 5); const {Tt: Tt0, Pt: Pt0} = totalsFromMach(atm.T, atm.P, M0, p.gamma);
  const Pt2 = Pt0*p.pi_d; const Tt2 = Tt0;
  const comp = compressor(Tt2, Pt2, p.pi_c, p.eta_c, p.gamma, p.cp);
  const comb = combustor(comp.Tt3, comp.Pt3, p.Tt4, p.eta_b, p.dPcc_pct);
  const turb = turbine(comb.Tt4, comb.Pt4, comp.w_c, p.eta_t, p.eta_m, p.gamma, p.cp);
  const nozIdeal = nozzleIdeal(turb.Tt5, turb.Pt5, atm.P, p.gamma, p.R);
  const Ve_real = Math.sqrt(Math.max(0, p.eta_n)) * nozIdeal.Ve;
  const Te_real = nozIdeal.Te;

  const A_in = Math.PI*Math.pow(p.D_in_m/2,2);
  const mdot_air = atm.rho * V0 * A_in;
  const f = Math.max(0, (p.cp*(p.Tt4 - comp.Tt3))/(p.eta_b*p.LHV - p.cp*(p.Tt4 - turb.Tt5) + 1e-9));
  const mdot_fuel = f * mdot_air;
  const S = (1+f)*Ve_real - V0; const F_total = mdot_air*S; const F_kN = F_total/1000;

  const set = (k) => (e) => setP(prev=> ({...prev, [k]: toNum(e.target.value, prev[k])}));

  const headerTitles = ["Estación","k","p / kPa","T / K","ṁ / kg/s","v / m/s","a / m/s","M","τr","πr","π","η","OPR","Rc","Ta","f","ṁ_fuel / kg/s","Modo / Empuje"];

  const rows = [
    { label:"difusor", color:"bg-cyan-50", values:{ k:p.gamma.toFixed(3), p_kPa:(Pt2/1000).toFixed(2), T_K:Tt2.toFixed(2), mdot:(mdot_air.toFixed(3)), v:V0.toFixed(2), a:atm.a0.toFixed(2), M:M0.toFixed(3), tau_r:(Tt0/atm.T).toFixed(3), pi_r:(Pt0/atm.P).toFixed(3), pi:p.pi_d.toFixed(3), eta:"-", OPR:(p.pi_c*p.pi_d).toFixed(3), Rc:p.pi_c.toFixed(3), Ta:atm.T.toFixed(2), f:f.toExponential(3), mf:mdot_fuel.toFixed(4), modo:nozIdeal.choked?"Obturada":"No obturada" }},
    { label:"compre", color:"bg-cyan-50", values:{ k:p.gamma.toFixed(3), p_kPa:(comp.Pt3/1000).toFixed(2), T_K:comp.Tt3.toFixed(2), mdot:(mdot_air.toFixed(3)), v:"~0", a:"-", M:"~0", tau_r:(comp.Tt3/Tt2).toFixed(3), pi_r:p.pi_c.toFixed(3), pi:p.pi_c.toFixed(3), eta:p.eta_c.toFixed(2), OPR:(p.pi_c*p.pi_d).toFixed(3), Rc:p.pi_c.toFixed(3), Ta:"-", f:f.toExponential(3), mf:mdot_fuel.toFixed(4), modo:"" }},
    { label:"C.C.", color:"bg-rose-50", values:{ k:p.gamma.toFixed(3), p_kPa:(comb.Pt4/1000).toFixed(2), T_K:comb.Tt4.toFixed(2), mdot:((mdot_air+mdot_fuel).toFixed(3)), v:"~0", a:"-", M:"~0", tau_r:(comb.Tt4/comp.Tt3).toFixed(3), pi_r:(comb.Pt4/comp.Pt3).toFixed(3), pi:(1-p.dPcc_pct).toFixed(3), eta:p.eta_b.toFixed(2), OPR:(p.pi_c*p.pi_d).toFixed(3), Rc:p.pi_c.toFixed(3), Ta:"-", f:f.toExponential(3), mf:mdot_fuel.toFixed(4), modo:"" }},
    { label:"Turbina", color:"bg-rose-50", values:{ k:p.gamma.toFixed(3), p_kPa:(turb.Pt5/1000).toFixed(2), T_K:turb.Tt5.toFixed(2), mdot:((mdot_air+mdot_fuel).toFixed(3)), v:"~0", a:"-", M:"~0", tau_r:(turb.Tt5/comb.Tt4).toFixed(3), pi_r:(turb.Pt5/comb.Pt4).toFixed(3), pi:(turb.Pt5/comb.Pt4).toFixed(3), eta:p.eta_t.toFixed(2), OPR:(p.pi_c*p.pi_d).toFixed(3), Rc:p.pi_c.toFixed(3), Ta:"-", f:f.toExponential(3), mf:mdot_fuel.toFixed(4), modo:"" }},
    { label:"Tobera", color:"bg-amber-50", values:{ k:p.gamma.toFixed(3), p_kPa:(atm.P/1000).toFixed(2), T_K:Te_real.toFixed(2), mdot:((mdot_air+mdot_fuel).toFixed(3)), v:Ve_real.toFixed(2), a:(Math.sqrt(p.gamma*p.R*Te_real).toFixed(2)), M:nozIdeal.Me.toFixed(3), tau_r:(turb.Tt5/Te_real).toFixed(3), pi_r:"-", pi:"-", eta:p.eta_n.toFixed(2), OPR:(p.pi_c*p.pi_d).toFixed(3), Rc:p.pi_c.toFixed(3), Ta:"-", f:f.toExponential(3), mf:mdot_fuel.toFixed(4), modo:nozIdeal.choked?"Obturada":"No obturada" }},
    { label:"Emp.", color:"bg-cyan-50", values:{ k:"", p_kPa:"", T_K:"", mdot:((mdot_air+mdot_fuel).toFixed(3)), v:V0.toFixed(2), a:"", M:M0.toFixed(3), tau_r:"", pi_r:"", pi:"", eta:"", OPR:"", Rc:"", Ta:"", f:f.toExponential(3), mf:mdot_fuel.toFixed(4), modo:`${F_kN.toFixed(2)} kN` }},
  ];

  const empujeTabla = [{ Altitud_m:p.alt_m, V0_kmh:p.V0_kmh, D_m:p.D_in_m, mdot_air_kg_s:mdot_air.toFixed(3), f:f.toExponential(3), mdot_fuel_kg_s:mdot_fuel.toFixed(4), Ve_m_s:Ve_real.toFixed(2), V0_m_s:V0.toFixed(2), S_Ns_kg:S.toFixed(2), Empuje_kN:F_kN.toFixed(2), Tobera:nozIdeal.choked?"Obturada":"No obturada", eta_n:p.eta_n.toFixed(2) }];

  return (
    <div className="min-h-screen bg-[#f5efde] p-6 md:p-10">
      <h1 className="text-2xl md:text-3xl font-semibold text-center mb-6">Análisis Termodinámico de un turbo Reactor</h1>

      <section className="max-w-7xl mx-auto bg-white rounded-2xl shadow p-4 mb-6">
        <h2 className="font-semibold mb-3">Tabla de Estaciones</h2>
        <div className="overflow-auto">
          <table className="min-w-full text-xs md:text-sm border">
            <thead>
              <tr className="bg-gray-100">
                {["Estación","k","p / kPa","T / K","ṁ / kg/s","v / m/s","a / m/s","M","τr","πr","π","η","OPR","Rc","Ta","f","ṁ_fuel / kg/s","Modo / Empuje"].map(h => <th key={h} className="px-2 py-1 whitespace-nowrap text-left border">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((row,i)=> (
                <tr key={i} className={`${row.color}`}>
                  <td className="px-2 py-1 whitespace-nowrap border">{row.label}</td>
                  <td className="px-2 py-1 whitespace-nowrap border">{row.values.k}</td>
                  <td className="px-2 py-1 whitespace-nowrap border">{row.values.p_kPa}</td>
                  <td className="px-2 py-1 whitespace-nowrap border">{row.values.T_K}</td>
                  <td className="px-2 py-1 whitespace-nowrap border">{row.values.mdot}</td>
                  <td className="px-2 py-1 whitespace-nowrap border">{row.values.v}</td>
                  <td className="px-2 py-1 whitespace-nowrap border">{row.values.a}</td>
                  <td className="px-2 py-1 whitespace-nowrap border">{row.values.M}</td>
                  <td className="px-2 py-1 whitespace-nowrap border">{row.values.tau_r}</td>
                  <td className="px-2 py-1 whitespace-nowrap border">{row.values.pi_r}</td>
                  <td className="px-2 py-1 whitespace-nowrap border">{row.values.pi}</td>
                  <td className="px-2 py-1 whitespace-nowrap border">{row.values.eta}</td>
                  <td className="px-2 py-1 whitespace-nowrap border">{row.values.OPR}</td>
                  <td className="px-2 py-1 whitespace-nowrap border">{row.values.Rc}</td>
                  <td className="px-2 py-1 whitespace-nowrap border">{row.values.Ta}</td>
                  <td className="px-2 py-1 whitespace-nowrap border">{row.values.f}</td>
                  <td className="px-2 py-1 whitespace-nowrap border">{row.values.mf}</td>
                  <td className="px-2 py-1 whitespace-nowrap border">{row.values.modo}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex gap-3 items-center">
          <ExportCSV rows={rows.map(r=>({Estacion:r.label, ...r.values}))} name="tabla_estaciones" />
          <div className="text-sm">Empuje: <span className="font-semibold">{F_kN.toFixed(2)} kN</span></div>
        </div>
      </section>

      <section className="max-w-7xl mx-auto bg-white rounded-2xl shadow p-4 mb-6">
        <h2 className="font-semibold mb-3">Datos de Diseño</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
          <label className="flex flex-col">Altitud (m)<input className="border rounded px-2 py-1" value={p.alt_m} onChange={e=>setP(prev=>({...prev, alt_m: toNum(e.target.value, prev.alt_m)}))} /></label>
          <label className="flex flex-col">V₀ (km/h)<input className="border rounded px-2 py-1" value={p.V0_kmh} onChange={e=>setP(prev=>({...prev, V0_kmh: toNum(e.target.value, prev.V0_kmh)}))} /></label>
          <label className="flex flex-col">D entrada (m)<input className="border rounded px-2 py-1" value={p.D_in_m} onChange={e=>setP(prev=>({...prev, D_in_m: toNum(e.target.value, prev.D_in_m)}))} /></label>
          <label className="flex flex-col">γ<input className="border rounded px-2 py-1" value={p.gamma} onChange={e=>setP(prev=>({...prev, gamma: toNum(e.target.value, prev.gamma)}))} /></label>
          <label className="flex flex-col">R (J/kgK)<input className="border rounded px-2 py-1" value={p.R} onChange={e=>setP(prev=>({...prev, R: toNum(e.target.value, prev.R)}))} /></label>
          <label className="flex flex-col">c_p (J/kgK)<input className="border rounded px-2 py-1" value={p.cp} onChange={e=>setP(prev=>({...prev, cp: toNum(e.target.value, prev.cp)}))} /></label>
          <label className="flex flex-col">π_d<input className="border rounded px-2 py-1" value={p.pi_d} onChange={e=>setP(prev=>({...prev, pi_d: toNum(e.target.value, prev.pi_d)}))} /></label>
          <label className="flex flex-col">π_c<input className="border rounded px-2 py-1" value={p.pi_c} onChange={e=>setP(prev=>({...prev, pi_c: toNum(e.target.value, prev.pi_c)}))} /></label>
          <label className="flex flex-col">η_c<input className="border rounded px-2 py-1" value={p.eta_c} onChange={e=>setP(prev=>({...prev, eta_c: toNum(e.target.value, prev.eta_c)}))} /></label>
          <label className="flex flex-col">ΔP_cc (%)<input className="border rounded px-2 py-1" value={Math.round(p.dPcc_pct*100)} onChange={e=>setP(prev=>({...prev, dPcc_pct: toNum(e.target.value, prev.dPcc_pct)/100}))} /></label>
          <label className="flex flex-col">η_b<input className="border rounded px-2 py-1" value={p.eta_b} onChange={e=>setP(prev=>({...prev, eta_b: toNum(e.target.value, prev.eta_b)}))} /></label>
          <label className="flex flex-col">η_t<input className="border rounded px-2 py-1" value={p.eta_t} onChange={e=>setP(prev=>({...prev, eta_t: toNum(e.target.value, prev.eta_t)}))} /></label>
          <label className="flex flex-col">η_m<input className="border rounded px-2 py-1" value={p.eta_m} onChange={e=>setP(prev=>({...prev, eta_m: toNum(e.target.value, prev.eta_m)}))} /></label>
          <label className="flex flex-col">η_n tobera<input className="border rounded px-2 py-1" value={p.eta_n} onChange={e=>setP(prev=>({...prev, eta_n: toNum(e.target.value, prev.eta_n)}))} /></label>
          <label className="flex flex-col">LHV (J/kg)<input className="border rounded px-2 py-1" value={p.LHV} onChange={e=>setP(prev=>({...prev, LHV: toNum(e.target.value, prev.LHV)}))} /></label>
          <label className="flex flex-col">Tt4 (K)<input className="border rounded px-2 py-1" value={p.Tt4} onChange={e=>setP(prev=>({...prev, Tt4: toNum(e.target.value, prev.Tt4)}))} /></label>
        </div>
      </section>

      <section className="max-w-7xl mx-auto bg-white rounded-2xl shadow p-4 mb-10">
        <h2 className="font-semibold mb-3">Tabla “Empuje”</h2>
        <div className="overflow-auto">
          <table className="min-w-full text-xs md:text-sm border">
            <thead>
              <tr className="bg-gray-100">
                {Object.keys(empujeTabla[0]).map(h => <th key={h} className="px-2 py-1 text-left whitespace-nowrap border">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {empujeTabla.map((r,i)=> (
                <tr key={i}>
                  {Object.values(r).map((v,j)=>(<td key={j} className="px-2 py-1 whitespace-nowrap border">{String(v)}</td>))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex gap-3 items-center">
          <ExportCSV rows={empujeTabla} name="tabla_empuje" />
          <div className="text-sm">Empuje: <span className="font-semibold">{F_kN.toFixed(2)} kN</span></div>
        </div>
      </section>
    </div>
  )
}
