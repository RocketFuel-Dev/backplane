import React, { useState, useRef, useEffect } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { Search } from 'lucide-react'
import { Input } from '@/components/ui/input'

interface GlobalSearchProps {
  currentPage: 'sites' | 'fibers'
}

export function GlobalSearch({ currentPage }: GlobalSearchProps) {
  const [searchValue, setSearchValue] = useState('')
  const navigate = useNavigate()
  const location = useLocation()
  const debounceRef = useRef<NodeJS.Timeout | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // Initialize search value from URL params
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const q = params.get('q') || ''
    setSearchValue(q)
  }, [location.search])

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current)
      }
    }
  }, [])

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newValue = e.target.value
    setSearchValue(newValue)

    // Clear existing timer
    if (debounceRef.current) {
      clearTimeout(debounceRef.current)
    }

    // Update URL with search params after debounce
    debounceRef.current = setTimeout(() => {
      const params = new URLSearchParams(location.search)
      
      if (newValue.trim()) {
        params.set('q', newValue.trim())
      } else {
        params.delete('q')
      }
      
      // Reset to first page when searching
      params.delete('page')
      
      const newSearch = params.toString()
      const newPath = location.pathname + (newSearch ? `?${newSearch}` : '')
      
      navigate(newPath, { replace: true })
    }, 300)
  }

  return (
    <div className="relative">
      <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
      <Input
        ref={inputRef}
        placeholder={`Search ${currentPage}...`}
        value={searchValue}
        onChange={handleSearchChange}
        className="pl-10 bg-muted/50"
      />
    </div>
  )
}
