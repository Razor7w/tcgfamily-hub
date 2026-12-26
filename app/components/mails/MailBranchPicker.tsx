'use client'

import {
  Autocomplete,
  Box,
  FormHelperText,
  Skeleton,
  TextField,
  Typography
} from '@mui/material'
import { alpha } from '@mui/material/styles'
import type { StoreBranchRow } from '@/lib/store-branch'

const CARD_PICKER_MAX = 4

export type MailBranchPickerProps = {
  options: StoreBranchRow[]
  value: StoreBranchRow | null
  onChange: (value: StoreBranchRow | null) => void
  label: string
  required?: boolean
  error?: boolean
  helperText?: string
  disabled?: boolean
  loading?: boolean
  emptyText?: string
  sx?: object
}

function branchOptionLabel(branch: StoreBranchRow) {
  return branch.address?.trim()
    ? `${branch.name} · ${branch.address}`
    : branch.name
}

export default function MailBranchPicker({
  options,
  value,
  onChange,
  label,
  required = false,
  error = false,
  helperText,
  disabled = false,
  loading = false,
  emptyText = 'Sin sucursales',
  sx
}: MailBranchPickerProps) {
  const useCards = options.length > 0 && options.length <= CARD_PICKER_MAX
  const labelId = `${label.replace(/\s+/g, '-').toLowerCase()}-label`

  if (loading && options.length === 0) {
    return (
      <Box sx={sx}>
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ display: 'block', mb: 0.75, fontWeight: 600 }}
        >
          {label}
          {required ? ' *' : ''}
        </Typography>
        <Box
          sx={{
            display: 'grid',
            gap: 1,
            gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }
          }}
        >
          <Skeleton variant="rounded" height={72} />
          <Skeleton variant="rounded" height={72} />
        </Box>
      </Box>
    )
  }

  if (!useCards) {
    return (
      <Autocomplete<StoreBranchRow>
        size="small"
        options={options}
        value={value}
        onChange={(_, next) => onChange(next)}
        getOptionLabel={branchOptionLabel}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        disabled={disabled || loading || options.length === 0}
        loading={loading}
        noOptionsText={loading ? 'Cargando sucursales…' : emptyText}
        sx={sx}
        renderInput={params => (
          <TextField
            {...params}
            label={label}
            required={required}
            error={error}
            helperText={helperText}
          />
        )}
      />
    )
  }

  return (
    <Box sx={sx}>
      <Typography
        id={labelId}
        variant="caption"
        color={error ? 'error' : 'text.secondary'}
        sx={{ display: 'block', mb: 0.75, fontWeight: 600 }}
      >
        {label}
        {required ? ' *' : ''}
      </Typography>
      <Box
        role="radiogroup"
        aria-labelledby={labelId}
        aria-required={required}
        aria-invalid={error || undefined}
        sx={{
          display: 'grid',
          gap: 1,
          gridTemplateColumns:
            options.length === 1 ? '1fr' : { xs: '1fr', sm: '1fr 1fr' }
        }}
      >
        {options.map(branch => {
          const selected = value?.id === branch.id
          return (
            <Box
              key={branch.id}
              component="button"
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => onChange(branch)}
              sx={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 0.35,
                width: '100%',
                minHeight: 72,
                px: 1.5,
                py: 1.25,
                textAlign: 'left',
                cursor: disabled ? 'default' : 'pointer',
                borderRadius: 1.5,
                border: '1.5px solid',
                borderColor: selected
                  ? 'primary.main'
                  : error
                    ? 'error.main'
                    : 'divider',
                bgcolor: selected
                  ? theme => alpha(theme.palette.primary.main, 0.08)
                  : 'background.paper',
                color: 'text.primary',
                opacity: disabled ? 0.6 : 1,
                transition:
                  'border-color 120ms ease, background-color 120ms ease',
                '&:hover': disabled
                  ? undefined
                  : {
                      borderColor: selected ? 'primary.main' : 'text.secondary',
                      bgcolor: selected
                        ? theme => alpha(theme.palette.primary.main, 0.12)
                        : 'action.hover'
                    },
                '&:focus-visible': {
                  outline: '2px solid',
                  outlineColor: 'primary.main',
                  outlineOffset: 2
                }
              }}
            >
              <Typography
                variant="body2"
                sx={{ fontWeight: 700, lineHeight: 1.3 }}
              >
                {branch.name}
              </Typography>
              {branch.address?.trim() ? (
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ lineHeight: 1.35 }}
                >
                  {branch.address}
                </Typography>
              ) : null}
            </Box>
          )
        })}
      </Box>
      {helperText ? (
        <FormHelperText error={error} sx={{ mx: 0, mt: 0.75 }}>
          {helperText}
        </FormHelperText>
      ) : null}
    </Box>
  )
}
