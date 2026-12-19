import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { startHunt } from '@/api/client'

/** Makes a hunt for this player, and opens it. */
export function useNewHunt() {
  const client = useQueryClient()
  const navigate = useNavigate()
  return useMutation({
    mutationFn: startHunt,
    onSuccess: (hunt) => {
      client.setQueryData(['hunt', hunt.id], hunt)
      client.invalidateQueries({ queryKey: ['hunts'] })
      navigate(`/hunt/${hunt.id}`)
    },
  })
}
