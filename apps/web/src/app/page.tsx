import { HomeDesign } from '@/components/home/HomeDesign'
import { connection } from 'next/server'
import { loadHomeReview } from '@/services/home-review.service'

export default async function Home() {
  await connection()
  const review = await loadHomeReview().catch((error) => {
    console.error('Could not load the recent match review:', error)
    return null
  })
  return <HomeDesign review={review} />
}
