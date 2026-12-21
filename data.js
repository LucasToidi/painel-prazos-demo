/* ============================================================
   Dados 100% fictícios para demonstração.
   Nenhuma informação real de órgão público é utilizada.
   ============================================================ */

export const uid = () =>
  (globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.random().toString(16).slice(2)}`);

const pad = (n) => String(n).padStart(2, '0');

export function iso(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayISO() {
  return iso(new Date());
}

/** Soma dias a uma data ISO sem usar UTC (evita troca de dia por fuso). */
export function addDays(baseISO, days) {
  const [y, m, d] = baseISO.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days, 12);
  return iso(dt);
}

export function parseISO(s) {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}

export function diffDays(fromISO, toISO) {
  const a = parseISO(fromISO);
  const b = parseISO(toISO);
  if (!a || !b) return null;
  return Math.round((b - a) / 86400000);
}

const dateFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const monthFmt = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });
const moneyFmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function fmtDate(s) {
  const d = parseISO(s);
  if (!d) return 'n/d';
  return dateFmt.format(d);
}

export function fmtMonthYear(s) {
  const d = parseISO(s);
  if (!d) return 'n/d';
  return monthFmt.format(d);
}

export function fmtMoney(v) {
  return moneyFmt.format(Number(v || 0));
}

const T = todayISO();
const rel = (n) => (n === null || n === undefined ? '' : addDays(T, n));

function makeProcess(spec) {
  const p = {
    uid: uid(),
    id: spec.id,
    subject: spec.subject,
    institution: spec.institution || 'Secretaria Municipal de-administração (fictícia)',
    flow: spec.flow || 'FAG',
    createdAt: rel(-spec.age ?? -30),
    contract: {
      has: !!spec.contract,
      number: spec.contract?.number || '',
      start: rel(spec.contract?.start ?? null),
      end: rel(spec.contract?.end ?? null),
      pubStart: rel(spec.contract?.pubStart ?? null),
      pubEnd: rel(spec.contract?.pubEnd ?? null),
    },
    ata: {
      has: !!spec.ata,
      number: spec.ata?.number || '',
      start: rel(spec.ata?.start ?? null),
      end: rel(spec.ata?.end ?? null),
      pubStart: rel(spec.ata?.pubStart ?? null),
      pubEnd: rel(spec.ata?.pubEnd ?? null),
    },
    payment: {
      has: !!spec.payment,
      first: rel(spec.payment?.first ?? null),
      day: spec.payment?.day || 10,
      value: spec.payment?.value || 0,
    },
    secti: {
      orderNumber: spec.secti?.orderNumber || '',
      invoices: (spec.secti?.invoices || []).map((inv) => ({
        uid: uid(),
        number: inv.number,
        closing: rel(inv.closing ?? null),
        issued: rel(inv.issued ?? null),
        sent: rel(inv.sent ?? null),
        released: rel(inv.released ?? null),
        due: rel(inv.due ?? null),
        paid: rel(inv.paid ?? null),
        needsAlert: !!inv.needsAlert,
      })),
    },
    notes: spec.notes || '',
  };
  // Parcelas recorrentes geradas a partir da primeira data (regra dia 31 = último dia do mês).
  p.installments = [];
  if (p.payment.has && p.payment.first) {
    for (let i = 0; i < 3; i++) {
      const [y, m] = p.payment.first.split('-').map(Number);
      const base = new Date(y, m - 1 + i, 12);
      const last = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
      base.setDate(Math.min(p.payment.day, last));
      p.installments.push({ uid: uid(), due: iso(base), value: p.payment.value, paid: i === 0 || (spec.age > 30 && i === 1) });
    }
  }
  return p;
}

export const DEFAULT_CONFIG = Object.freeze({
  pay: 5,
  ren: 30,
  ata: 60,
  sectiIssue: 5,
  sectiPayment: 20,
});

export function seedState() {
  const specs = [
    {
      id: '0123/2026', subject: 'Contrato de manutenção predial · Bloco A', institution: 'Secretaria de Obras (fictícia)',
      flow: 'FAG', age: 40, contract: { number: 'CT-0042/2026', start: -200, end: 18, pubStart: -190, pubEnd: 7 },
      payment: { first: -40, day: 10, value: 18400 }, firstPaid: true,
    },
    {
      id: '0087/2026', subject: 'Ata de registro de preços · material de limpeza', institution: 'Almoxarifado Central (fictício)',
      flow: 'FAG', age: 65, ata: { number: 'ARP-0011/2026', start: -150, end: 45, pubStart: -140, pubEnd: 3 },
      payment: { first: -25, day: 15, value: 6200 },
    },
    {
      id: '0211/2026', subject: 'Ordem de fornecimento · equipamentos de informática', institution: 'Secretaria de Tecnologia (fictícia)',
      flow: 'SECTI', age: 28, secti: {
        orderNumber: 'OF-0098/2026',
        invoices: [
          { number: 'NF-2026-0417', closing: 2, issued: '', sent: '', released: '', due: '', needsAlert: true },
          { number: 'NF-2026-0388', closing: -20, issued: -18, sent: -16, released: -10, due: 10, paid: '', needsAlert: true },
        ],
      },
    },
    {
      id: '0156/2026', subject: 'Contrato de consultoria · plano diretor', institution: 'Secretaria de Planejamento (fictícia)',
      flow: 'FAG', age: 90, contract: { number: 'CT-0031/2026', start: -300, end: -6, pubStart: -290, pubEnd: -280 },
      payment: { first: -90, day: 20, value: 32500 },
      notes: 'Vigência encerrada; aguardando decisão sobre prorrogação.',
    },
    {
      id: '0044/2026', subject: 'Ata de registro de preços · gêneros alimentícios', institution: 'Secretaria de Educação (fictícia)',
      flow: 'FAG', age: 120, ata: { number: 'ARP-0004/2026', start: -260, end: 12, pubStart: -250 },
      payment: { first: -60, day: 5, value: 12800 },
    },
    {
      id: '0198/2026', subject: 'Fornecimento de medicamentos · lote 03', institution: 'Secretaria de Saúde (fictícia)',
      flow: 'SECTI', age: 15, secti: {
        orderNumber: 'OF-0071/2026',
        invoices: [
          { number: 'NF-2026-0390', closing: -8, issued: -7, sent: -6, released: '', due: '', needsAlert: true },
          { number: 'NF-2026-0361', closing: -35, issued: -34, sent: -33, released: -30, due: -10, paid: -9, needsAlert: true },
        ],
      },
    },
    {
      id: '0302/2026', subject: 'Contrato de segurança patrimonial', institution: 'Secretaria de Administração (fictícia)',
      flow: 'FAG', age: 10, contract: { number: 'CT-0060/2026', start: -60, end: 120, pubStart: -55, pubEnd: -48 },
      payment: { first: -30, day: 8, value: 24700 }, firstPaid: true,
    },
    {
      id: '0277/2026', subject: 'Serviço de internet e link dedicado', institution: 'Secretaria de Tecnologia (fictícia)',
      flow: 'FAG', age: 55, contract: { number: 'CT-0055/2026', start: -100, end: 74, pubStart: -95, pubEnd: -88 },
      payment: { first: -50, day: 12, value: 9900 },
    },
    {
      id: '0134/2026', subject: 'Aquisição de mobiliário · salas de reunião', institution: 'Almoxarifado Central (fictício)',
      flow: 'SECTI', age: 34, secti: {
        orderNumber: 'OF-0082/2026',
        invoices: [{ number: 'NF-2026-0402', closing: -3, issued: -2, sent: -1, released: -1, due: 19, paid: '', needsAlert: true }],
      },
    },
    {
      id: '0066/2026', subject: 'Contrato de limpeza e conservação', institution: 'Secretaria de Obras (fictícia)',
      flow: 'FAG', age: 180, contract: { number: 'CT-0018/2026', start: -400, end: -120, pubStart: -390, pubEnd: -380 },
      payment: { first: -120, day: 10, value: 15300 },
      notes: 'Contrato vencido. Registro mantido para histórico.',
    },
    {
      id: '0240/2026', subject: 'Ata de registro de preços · papelaria', institution: 'Secretaria de Educação (fictícia)',
      flow: 'FAG', age: 75, ata: { number: 'ARP-0018/2026', start: -120, end: 95, pubStart: -115, pubEnd: -108 },
      payment: { first: -35, day: 31, value: 4300 }, firstPaid: true,
    },
    {
      id: '0189/2026', subject: 'Ordem de fornecimento · impressoras', institution: 'Secretaria de Tecnologia (fictícia)',
      flow: 'SECTI', age: 5, secti: {
        orderNumber: 'OF-0103/2026',
        invoices: [{ number: 'NF-2026-0420', closing: 9, issued: '', sent: '', released: '', due: '', needsAlert: true }],
      },
    },
    {
      id: '0098/2026', subject: 'Contrato de auditoria contábil', institution: 'Secretaria da Fazenda (fictícia)',
      flow: 'FAG', age: 140, contract: { number: 'CT-0027/2026', start: -220, end: 38, pubStart: -210, pubEnd: -200 },
      payment: { first: -70, day: 25, value: 41200 },
    },
    {
      id: '0316/2026', subject: 'Fornecimento de água mineral · eventos', institution: 'Secretaria de Cultura (fictícia)',
      flow: 'SECTI', age: 22, secti: {
        orderNumber: 'OF-0091/2026',
        invoices: [{ number: 'NF-2026-0399', closing: -12, issued: -11, sent: -10, released: -8, due: 12, paid: '', needsAlert: true }],
      },
    },
  ];

  return {
    version: 1,
    processes: specs.map(makeProcess),
    config: { ...DEFAULT_CONFIG },
    resolved: [],
    drafts: {},
  };
}

export function processFromForm(form, flow) {
  const p = makeProcess({
    id: form.id,
    subject: form.subject,
    institution: form.institution,
    flow,
    age: 0,
    contract: form.hasContract ? {
      number: form.contractNumber,
      start: form.contractStart,
      end: form.contractEnd,
      pubStart: form.contractPubStart,
      pubEnd: form.contractPubEnd,
    } : null,
    ata: form.hasAta ? {
      number: form.ataNumber,
      start: form.ataStart,
      end: form.ataEnd,
      pubStart: form.ataPubStart,
      pubEnd: form.ataPubEnd,
    } : null,
    payment: form.hasPayment ? { first: form.paymentFirst, day: Number(form.paymentDay) || 10, value: Number(form.paymentValue) || 0 } : null,
    secti: flow === 'SECTI' ? { orderNumber: form.orderNumber, invoices: [] } : null,
  });
  // form já contém datas absolutas: corrige as geradas por rel()
  const fix = (s) => s || '';
  p.contract.start = fix(form.contractStart); p.contract.end = fix(form.contractEnd);
  p.contract.pubStart = fix(form.contractPubStart); p.contract.pubEnd = fix(form.contractPubEnd);
  p.ata.start = fix(form.ataStart); p.ata.end = fix(form.ataEnd);
  p.ata.pubStart = fix(form.ataPubStart); p.ata.pubEnd = fix(form.ataPubEnd);
  p.payment.first = fix(form.paymentFirst);
  p.installments = [];
  if (p.payment.has && p.payment.first) {
    for (let i = 0; i < 3; i++) {
      const [y, m] = p.payment.first.split('-').map(Number);
      const base = new Date(y, m - 1 + i, 12);
      const last = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
      base.setDate(Math.min(p.payment.day, last));
      p.installments.push({ uid: uid(), due: iso(base), value: p.payment.value, paid: false });
    }
  }
  return p;
}
