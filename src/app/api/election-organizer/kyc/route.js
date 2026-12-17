import { NextResponse } from 'next/server';

function retiredResponse() {
  return NextResponse.json(
    {
      success: false,
      message:
        'Election organiser identity-document submissions are discontinued. A platform Super Admin handles manual account verification.',
    },
    { status: 410 }
  );
}

export async function GET() {
  return retiredResponse();
}

export async function POST() {
  return retiredResponse();
}
