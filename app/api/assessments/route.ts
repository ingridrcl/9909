import { NextRequest, NextResponse } from 'next/server';
import { hasSession, unauthorized } from '../_lib';

export const runtime = 'nodejs';

function credentials() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return { url: url.replace(/\/$/, ''), key };
}

function headers(key: string) {
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
  };
}

function setupRequired() {
  return NextResponse.json(
    { error: 'Cloud belum dikonfigurasi. Atur SUPABASE_URL dan SUPABASE_SECRET_KEY di environment server.' },
    { status: 503 },
  );
}

export async function GET(req: NextRequest) {
  if (!hasSession(req)) return unauthorized();
  const config = credentials();
  if (!config) return setupRequired();

  const id = req.nextUrl.searchParams.get('id');
  const selection = id
    ? `select=id,title,patient_count,patients,created_at&id=eq.${encodeURIComponent(id)}&limit=1`
    : 'select=id,title,patient_count,created_at&order=created_at.desc&limit=50';
  const response = await fetch(`${config.url}/rest/v1/saved_assessments?${selection}`, {
    headers: headers(config.key),
    cache: 'no-store',
  });
  if (!response.ok) {
    return NextResponse.json({ error: 'Data asesmen cloud tidak dapat dimuat.' }, { status: 502 });
  }
  const rows = await response.json();
  if (id) {
    if (!rows[0]) return NextResponse.json({ error: 'Asesmen tidak ditemukan.' }, { status: 404 });
    return NextResponse.json({ assessment: rows[0] });
  }
  return NextResponse.json({ assessments: rows });
}

export async function POST(req: NextRequest) {
  if (!hasSession(req)) return unauthorized();
  const config = credentials();
  if (!config) return setupRequired();

  const body = await req.json().catch(() => null);
  const patients = body?.patients;
  if (!Array.isArray(patients) || patients.length === 0 || patients.length > 500) {
    return NextResponse.json({ error: 'Data asesmen tidak valid atau melebihi 500 pasien.' }, { status: 400 });
  }
  const serialized = JSON.stringify(patients);
  if (new TextEncoder().encode(serialized).byteLength > 900_000) {
    return NextResponse.json({ error: 'Ukuran asesmen melebihi batas 900 KB.' }, { status: 413 });
  }
  if (patients.some((patient: unknown) =>
    !patient || typeof patient !== 'object' || Array.isArray(patient) ||
    Object.values(patient as Record<string, unknown>).some(value => typeof value !== 'string')
  )) {
    return NextResponse.json({ error: 'Format pasien tidak valid.' }, { status: 400 });
  }

  const title = `Asesmen · ${new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta',
  }).format(new Date())}`;
  const response = await fetch(`${config.url}/rest/v1/saved_assessments?select=id,title,patient_count,created_at`, {
    method: 'POST',
    headers: { ...headers(config.key), Prefer: 'return=representation' },
    body: JSON.stringify({ title, patient_count: patients.length, patients }),
    cache: 'no-store',
  });
  if (!response.ok) {
    return NextResponse.json({ error: 'Asesmen tidak dapat disimpan ke cloud.' }, { status: 502 });
  }
  const rows = await response.json();
  return NextResponse.json({ assessment: rows[0] }, { status: 201 });
}
