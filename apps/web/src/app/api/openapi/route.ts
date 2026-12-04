import { NextResponse } from 'next/server'
import { publicOpenapi } from '@/lib/openapi'

export function GET() {
  return NextResponse.json(publicOpenapi)
}
