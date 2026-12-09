import { appelerCerveau, type NovaCerveauReponse } from '../cerveau/novaCerveauHttp';

/**
 * Nova: the « Écoute ambiante » screen's view of the PC (cerveau routes `v1/ecoute/*` and
 * `v1/reglages`). The PC owns the passages, the facts drawn from them, the voice print and the
 * settings; the Mac's listening reads the same settings. Nothing here holds audio.
 */

export type NovaFait = Readonly<{
  id: string;
  /** `engagement`, `decision`, `evenement_prevu`, `information`. */
  type: string;
  enonce: string;
  /** `active`, `incertaine`, `faite`, `annulee`, `remplacee`. */
  statut: string;
}>;

export type NovaPassage = Readonly<{
  id: string;
  /** `micro` or `systeme` (the other side of a call). */
  source: string;
  debut: string;
  texte: string;
  /** The transcription before the vocabulary corrector, when it changed something. */
  texteAvantCorrection: string | null;
  /** Romain edited the text. */
  corrige: boolean;
  locuteur: Readonly<{
    nom: string | null;
    ref: string | null;
    estRomain: boolean;
    /** Romain's own answer: `romain` (c'était moi), `pas_romain`, or none yet. */
    corrige: 'romain' | 'pas_romain' | null;
  }>;
  scene: string | null;
  modeleStt: string | null;
  pourNova: boolean;
  faits: ReadonlyArray<NovaFait>;
}>;

type Echec = Exclude<NovaCerveauReponse, { kind: 'ok' }>;

export type NovaPassagesResultat = Readonly<{ kind: 'ok'; passages: NovaPassage[]; suite: string | null }> | Echec;

function texte(valeur: unknown): string {
  return typeof valeur === 'string' ? valeur.trim() : '';
}

function texteOuNull(valeur: unknown): string | null {
  return texte(valeur) || null;
}

function objet(valeur: unknown): Record<string, unknown> {
  return valeur && typeof valeur === 'object' && !Array.isArray(valeur) ? (valeur as Record<string, unknown>) : {};
}

function parseFait(brut: unknown): NovaFait | null {
  const f = objet(brut);
  const id = texte(f.id);
  const enonce = texte(f.enonce);
  if (!id || !enonce) return null;
  return { id, type: texte(f.type), enonce, statut: texte(f.statut) };
}

export function parseNovaPassage(brut: unknown): NovaPassage | null {
  const p = objet(brut);
  const id = texte(p.id);
  const phrase = texte(p.texte);
  if (!id || !phrase) return null;
  const l = objet(p.locuteur);
  const corrige = l.corrige === 'romain' || l.corrige === 'pas_romain' ? l.corrige : null;
  return {
    id,
    source: texte(p.source) || 'micro',
    debut: texte(p.debut),
    texte: phrase,
    texteAvantCorrection: texteOuNull(p.texte_brut),
    corrige: p.corrige === true,
    locuteur: { nom: texteOuNull(l.nom), ref: texteOuNull(l.ref), estRomain: l.est_romain === true, corrige },
    scene: texteOuNull(p.scene),
    modeleStt: texteOuNull(p.modele_stt),
    pourNova: p.pour_nova === true,
    faits: (Array.isArray(p.faits) ? p.faits : []).map(parseFait).filter((f): f is NovaFait => f !== null),
  };
}

type Acces = Readonly<{ artefactsUrl: string; jeton: string; fetchImpl?: typeof fetch }>;

/** The most recent passages first; `avant` is the `suite` of the previous page. */
export async function lireNovaPassages(params: Acces & Readonly<{ avant?: string | null; limite?: number }>): Promise<NovaPassagesResultat> {
  const query = new URLSearchParams({ limite: String(params.limite ?? 50) });
  if (params.avant) query.set('avant', params.avant);
  const reponse = await appelerCerveau({ ...params, path: `v1/ecoute/passages?${query.toString()}` });
  if (reponse.kind !== 'ok') return reponse;
  const corps = objet(reponse.body);
  const passages = (Array.isArray(corps.passages) ? corps.passages : [])
    .map(parseNovaPassage)
    .filter((p): p is NovaPassage => p !== null);
  return { kind: 'ok', passages, suite: texteOuNull(corps.suite) };
}

export type NovaCorrection =
  | Readonly<{ type: 'texte'; passageId: string; texte: string }>
  /** Only a « c'était moi » feeds Romain's voice print; « ce n'était pas moi » never does. */
  | Readonly<{ type: 'locuteur'; passageId: string; cEtaitMoi: boolean }>
  | Readonly<{ type: 'pour_nova'; passageId: string }>
  /** Also removes the facts that rested only on this passage (the PC keeps a 30-day bin). */
  | Readonly<{ type: 'supprimer_passage'; passageId: string }>
  | Readonly<{ type: 'supprimer_fait'; faitId: string }>;

export async function corrigerNovaPassage(params: Acces & Readonly<{ correction: NovaCorrection }>): Promise<NovaCerveauReponse> {
  const c = params.correction;
  if (c.type === 'supprimer_fait') {
    return await appelerCerveau({ ...params, method: 'DELETE', path: `v1/ecoute/faits/${encodeURIComponent(c.faitId)}` });
  }
  const passage = `v1/ecoute/passages/${encodeURIComponent(c.passageId)}`;
  switch (c.type) {
    case 'texte':
      return await appelerCerveau({ ...params, method: 'POST', path: `${passage}/texte`, body: { texte: c.texte } });
    case 'locuteur':
      return await appelerCerveau({ ...params, method: 'POST', path: `${passage}/locuteur`, body: { c_etait_moi: c.cEtaitMoi } });
    case 'pour_nova':
      return await appelerCerveau({ ...params, method: 'POST', path: `${passage}/pour-nova`, body: {} });
    case 'supprimer_passage':
      return await appelerCerveau({ ...params, method: 'DELETE', path: passage });
  }
}

// MARK: - Décisions

/** A decision or commitment drawn from a captured conversation (`GET /v1/ecoute/decisions`). */
export type NovaDecision = Readonly<{
  id: string;
  type: 'decision' | 'engagement';
  /** When the conversation happened. */
  le: string;
  enonce: string;
  /** The very first wording, once Romain corrected it. */
  enonceOrigine: string | null;
  /** The sentence it was drawn from. */
  citation: string | null;
  passageId: string | null;
  /**
   * `active`, `incertaine` (shown in the conditional), `en_attente_condition` (waits for its
   * condition, met by a later word or message, not by Confirm), `faite`, `annulee`, `remplacee`.
   */
  statut: string;
  confirme: boolean;
  echeance: string | null;
  qui: string | null;
  /** Who said it: « Romain », a name or « Voix N ». */
  ditPar: string | null;
  condition: NovaDecisionCondition | null;
  /** From 0 to 1. */
  certitude: number | null;
}>;

export type NovaDecisionCondition = Readonly<{
  type: 'apres' | 'quand' | 'si' | 'date';
  texte: string;
  declencheur: string | null;
  date: string | null;
}>;

const TYPES_CONDITION: ReadonlyArray<NovaDecisionCondition['type']> = ['apres', 'quand', 'si', 'date'];

function parseCondition(brut: unknown): NovaDecisionCondition | null {
  const c = objet(brut);
  const type = TYPES_CONDITION.find((candidat) => candidat === c.type);
  const libelle = texte(c.texte);
  if (!type || !libelle) return null;
  return { type, texte: libelle, declencheur: texteOuNull(c.declencheur), date: texteOuNull(c.date) };
}

function certitudeOuNull(valeur: unknown): number | null {
  return typeof valeur === 'number' && valeur >= 0 && valeur <= 1 ? valeur : null;
}

export function parseNovaDecision(brut: unknown): NovaDecision | null {
  const d = objet(brut);
  const id = texte(d.id);
  const enonce = texte(d.enonce);
  if (!id || !enonce) return null;
  return {
    id,
    type: d.type === 'engagement' ? 'engagement' : 'decision',
    le: texte(d.le),
    enonce,
    enonceOrigine: texteOuNull(d.enonce_origine),
    citation: texteOuNull(d.citation),
    passageId: texteOuNull(d.passage_id),
    statut: texte(d.statut) || 'active',
    confirme: d.confirme === true,
    echeance: texteOuNull(d.echeance),
    qui: texteOuNull(d.qui),
    ditPar: texteOuNull(d.dit_par),
    condition: parseCondition(d.condition),
    certitude: certitudeOuNull(d.certitude),
  };
}

export type NovaDecisionsResultat = Readonly<{ kind: 'ok'; decisions: NovaDecision[]; suite: string | null }> | Echec;

export async function lireNovaDecisions(params: Acces & Readonly<{ avant?: string | null; limite?: number }>): Promise<NovaDecisionsResultat> {
  const query = new URLSearchParams({ limite: String(params.limite ?? 50) });
  if (params.avant) query.set('avant', params.avant);
  const reponse = await appelerCerveau({ ...params, path: `v1/ecoute/decisions?${query.toString()}` });
  if (reponse.kind !== 'ok') return reponse;
  const corps = objet(reponse.body);
  const decisions = (Array.isArray(corps.decisions) ? corps.decisions : [])
    .map(parseNovaDecision)
    .filter((d): d is NovaDecision => d !== null);
  return { kind: 'ok', decisions, suite: texteOuNull(corps.suite) };
}

export type NovaDecisionResultat = Readonly<{ kind: 'ok'; decision: NovaDecision }> | Echec;

async function ecrireDecision(params: Acces & Readonly<{ id: string; action: 'confirmer' | 'corriger'; body: unknown }>): Promise<NovaDecisionResultat> {
  const reponse = await appelerCerveau({
    ...params,
    method: 'POST',
    path: `v1/ecoute/decisions/${encodeURIComponent(params.id)}/${params.action}`,
    body: params.body,
  });
  if (reponse.kind !== 'ok') return reponse;
  const decision = parseNovaDecision(reponse.body);
  return decision ? { kind: 'ok', decision } : { kind: 'erreur', status: 200, message: null };
}

/** Romain confirms it: an uncertain one becomes active. */
export async function confirmerNovaDecision(params: Acces & Readonly<{ id: string }>): Promise<NovaDecisionResultat> {
  return await ecrireDecision({ ...params, action: 'confirmer', body: {} });
}

/** A correction is also a confirmation; the PC keeps the first wording. Removal: `supprimer_fait`. */
export async function corrigerNovaDecision(params: Acces & Readonly<{ id: string; enonce: string }>): Promise<NovaDecisionResultat> {
  return await ecrireDecision({ ...params, action: 'corriger', body: { enonce: params.enonce } });
}

export type NovaFinReunionResultat = Readonly<{ kind: 'ok'; closes: number }> | Echec;

/** Romain says the meeting is over: the PC closes it now and reads it back. `closes`: 0 when none was under way. */
export async function finirNovaReunion(params: Acces): Promise<NovaFinReunionResultat> {
  const reponse = await appelerCerveau({ ...params, method: 'POST', path: 'v1/ecoute/fin-reunion', body: {} });
  if (reponse.kind !== 'ok') return reponse;
  const closes = objet(reponse.body).closes;
  return { kind: 'ok', closes: Array.isArray(closes) ? closes.length : 0 };
}

// MARK: - Réglages

export type NovaPlageHoraire = Readonly<{ jours: ReadonlyArray<number>; debut: string; fin: string }>;
export type NovaModeleBatterie = 'hybride' | 'parakeet' | 'whisper';

/** The listening settings as the PC stores them (`GET /v1/mac/reglages`), with the PC's defaults. */
export type NovaEcouteReglages = Readonly<{
  ecoute_autorisee: boolean;
  pause_jusqu_a: string | null;
  /** Empty: the whole day. */
  plages: ReadonlyArray<NovaPlageHoraire>;
  modele_batterie: NovaModeleBatterie;
  applis_exclues: ReadonlyArray<string>;
  lieux_exclus: ReadonlyArray<string>;
  /** Null: kept with no limit. */
  conservation_jours: number | null;
  wifi_ecoute: ReadonlyArray<string>;
  seuil_parler: number;
  seuil_carte: number;
}>;

export type NovaEcouteReglagesResultat = Readonly<{ kind: 'ok'; reglages: NovaEcouteReglages }> | Echec;

/** The PC's own defaults (`ReglagesAdressage` on the Mac). */
const SEUIL_PARLER = 0.7;
const SEUIL_CARTE = 0.4;

const HEURE = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/u;

function listeTextes(valeur: unknown): string[] {
  return Array.isArray(valeur) ? valeur.map(texte).filter(Boolean) : [];
}

function nombre(valeur: unknown, defaut: number): number {
  return typeof valeur === 'number' && Number.isFinite(valeur) ? valeur : defaut;
}

export function parseNovaEcouteReglages(brut: unknown): NovaEcouteReglages {
  const r = objet(brut);
  const adressage = objet(r.adressage);
  const plages: NovaPlageHoraire[] = [];
  for (const entree of Array.isArray(r.plages) ? r.plages : []) {
    const p = objet(entree);
    const debut = texte(p.debut);
    const fin = texte(p.fin);
    if (!HEURE.test(debut) || !HEURE.test(fin)) continue;
    const jours = Array.isArray(p.jours) ? p.jours.filter((j): j is number => Number.isInteger(j) && j >= 1 && j <= 7) : [1, 2, 3, 4, 5, 6, 7];
    plages.push({ jours, debut, fin });
  }
  const modele = r.modele_batterie;
  return {
    ecoute_autorisee: r.ecoute_autorisee !== false,
    pause_jusqu_a: texteOuNull(r.pause_jusqu_a),
    plages,
    modele_batterie: modele === 'parakeet' || modele === 'whisper' ? modele : 'hybride',
    applis_exclues: listeTextes(r.applis_exclues),
    lieux_exclus: listeTextes(r.lieux_exclus),
    conservation_jours: typeof r.conservation_jours === 'number' && r.conservation_jours >= 1 ? Math.round(r.conservation_jours) : null,
    wifi_ecoute: listeTextes(r.wifi_ecoute),
    seuil_parler: nombre(adressage.seuil_parler, SEUIL_PARLER),
    seuil_carte: nombre(adressage.seuil_carte, SEUIL_CARTE),
  };
}

export async function lireNovaEcouteReglages(params: Acces): Promise<NovaEcouteReglagesResultat> {
  const reponse = await appelerCerveau({ ...params, path: 'v1/mac/reglages' });
  if (reponse.kind !== 'ok') return reponse;
  return { kind: 'ok', reglages: parseNovaEcouteReglages(reponse.body) };
}

/**
 * Writes only the keys that changed (the PC merges them) and returns the PC's full settings after
 * the write. The two thresholds go inside `adressage`, which the PC merges too.
 */
export async function ecrireNovaEcouteReglages(params: Acces & Readonly<{ changements: Partial<NovaEcouteReglages> }>): Promise<NovaEcouteReglagesResultat> {
  const { seuil_parler, seuil_carte, ...aPlat } = params.changements;
  const adressage = {
    ...(seuil_parler !== undefined ? { seuil_parler } : {}),
    ...(seuil_carte !== undefined ? { seuil_carte } : {}),
  };
  const body = Object.keys(adressage).length > 0 ? { ...aPlat, adressage } : aPlat;
  const reponse = await appelerCerveau({ ...params, method: 'POST', path: 'v1/reglages', body });
  if (reponse.kind !== 'ok') return reponse;
  return { kind: 'ok', reglages: parseNovaEcouteReglages(reponse.body) };
}

/**
 * Trigger sensitivity: how readily Nova takes a sentence as meant for her (`seuil_parler`) or keeps it
 * as a question to confirm (`seuil_carte`). Lower thresholds mean a more responsive Nova.
 */
export const SENSIBILITES = {
  reservee: { seuil_parler: 0.8, seuil_carte: 0.55 },
  normale: { seuil_parler: SEUIL_PARLER, seuil_carte: SEUIL_CARTE },
  reactive: { seuil_parler: 0.6, seuil_carte: 0.3 },
} as const satisfies Record<string, Readonly<{ seuil_parler: number; seuil_carte: number }>>;

export type NovaSensibilite = keyof typeof SENSIBILITES;

/** The level these thresholds match, or null when they were set by hand to something else. */
export function sensibiliteDepuisSeuils(seuilParler: number, seuilCarte: number): NovaSensibilite | null {
  const proche = (a: number, b: number) => Math.abs(a - b) < 0.001;
  for (const [nom, seuils] of Object.entries(SENSIBILITES) as Array<[NovaSensibilite, (typeof SENSIBILITES)[NovaSensibilite]]>) {
    if (proche(seuils.seuil_parler, seuilParler) && proche(seuils.seuil_carte, seuilCarte)) return nom;
  }
  return null;
}
