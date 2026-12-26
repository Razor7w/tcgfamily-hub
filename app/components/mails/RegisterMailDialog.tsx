'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Drawer,
  FormControlLabel,
  IconButton,
  Popover,
  Stack,
  TextField,
  Typography,
  useTheme
} from '@mui/material'
import { useSession } from 'next-auth/react'
import { clean } from 'rut.js'
import { formatRutOnBlur, getRutFieldError } from '@/lib/rut-input'
import { useMe } from '@/hooks/useMe'
import { useMeStores, type MeStoreRow } from '@/hooks/useMeStores'
import {
  fetchMailRegisterDuplicateCheck,
  useMailBranchesForStore,
  useMailRegisterQuota,
  useRegisterMail,
  type MailRegisterDuplicateCheck
} from '@/hooks/useMails'
import { MAIL_REGISTER_DAILY_LIMIT } from '@/lib/mail-register-constants'
import { MAIL_CONTACT_PHONE_MAX } from '@/lib/mail-contact-phone'
import { formatMailTransferFee } from '@/lib/mail-store-transfer'
import type { StoreBranchRow } from '@/lib/store-branch'
import MailBranchPicker from '@/components/mails/MailBranchPicker'
import CopyMailWhatsAppButton from '@/components/mails/CopyMailWhatsAppButton'
import { getMailStatusChip } from '@/lib/mail-status'
import { mailPublicPath } from '@/lib/mail-public-status'

const OBS_MAX = 2000
const EMPTY_BRANCH_OPTIONS: StoreBranchRow[] = []

const REGISTER_MAIL_HELP_TEXT =
  'Ingresa el RUT del receptor. El correo quedará como pendiente de ingreso en tienda hasta que la tienda lo confirme. Se generará un código único: úsalo para identificar el envío en tienda y, una vez ingresado el paquete, para solicitar o retirar con el mismo código.'

export type RegisterMailDialogProps = {
  open: boolean
  onClose: () => void
}

function normalizeRutForApi(input: string) {
  const raw = input.trim()
  if (!raw) return ''
  try {
    return clean(raw)
  } catch {
    return raw
  }
}

export default function RegisterMailDialog({
  open,
  onClose
}: RegisterMailDialogProps) {
  const theme = useTheme()
  const { data: session, update: updateSession } = useSession()
  const { data: meProfile } = useMe()
  const needsSenderRut = !meProfile?.rut?.trim() && !session?.user?.rut?.trim()
  const { data: meStoresRes, isLoading: storesLoading } = useMeStores()
  const storeOptions = useMemo(
    () => (meStoresRes?.stores ?? []).filter(s => s.mailEnabled !== false),
    [meStoresRes?.stores]
  )
  const singleStore = storeOptions.length === 1

  const activeStoreId = useMemo(() => {
    const id =
      typeof session?.user?.activeStoreId === 'string'
        ? session.user.activeStoreId.trim()
        : ''
    return id && storeOptions.some(s => s.id === id) ? id : ''
  }, [session, storeOptions])

  const defaultStore = useMemo((): MeStoreRow | null => {
    if (storeOptions.length === 0) return null
    return (
      (activeStoreId ? storeOptions.find(s => s.id === activeStoreId) : null) ??
      storeOptions[0]!
    )
  }, [storeOptions, activeStoreId])

  const [userStore, setUserStore] = useState<MeStoreRow | null>(null)
  const selectedStore = open ? (userStore ?? defaultStore) : null

  /** Misma lógica que Header/SidebarLayout: primer render móvil, luego `md` real. */
  const [isMdUp, setIsMdUp] = useState(false)
  const desktopQuery = useMemo(() => {
    const q = theme.breakpoints.up('md')
    return q.startsWith('@media ') ? q.slice('@media '.length) : q
  }, [theme])
  useEffect(() => {
    const mq = window.matchMedia(desktopQuery)
    const onChange = () => setIsMdUp(mq.matches)
    onChange()
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange)
      return () => mq.removeEventListener('change', onChange)
    }
    mq.addListener(onChange)
    return () => mq.removeListener(onChange)
  }, [desktopQuery])

  const selectedStoreLabel = selectedStore?.name?.trim() || 'tu tienda'
  const titleFull = `Registrar correo en ${selectedStoreLabel}`

  const selectedStoreId = selectedStore?.id?.trim() ?? ''

  const registerMail = useRegisterMail()
  const {
    data: quota,
    isLoading: quotaLoading,
    isError: quotaError
  } = useMailRegisterQuota(selectedStoreId || null)
  const { data: branchesRes, isLoading: branchesLoading } =
    useMailBranchesForStore(selectedStoreId || null)
  const branchOptions = branchesRes?.branches ?? EMPTY_BRANCH_OPTIONS
  const branchRequired = Boolean(branchesRes?.required)

  const [userBranch, setUserBranch] = useState<StoreBranchRow | null>(null)
  const [transferOpen, setTransferOpen] = useState(false)
  const [userDestBranch, setUserDestBranch] = useState<StoreBranchRow | null>(
    null
  )
  const selectedBranch = useMemo(() => {
    if (!open || !selectedStoreId) return null
    if (userBranch && branchOptions.some(b => b.id === userBranch.id)) {
      return userBranch
    }
    return branchOptions.length === 1 ? branchOptions[0]! : null
  }, [open, selectedStoreId, userBranch, branchOptions])

  const destinationBranchOptions = useMemo(
    () => branchOptions.filter(b => b.id !== selectedBranch?.id),
    [branchOptions, selectedBranch]
  )
  const selectedDestBranch = useMemo(() => {
    if (!transferOpen) return null
    if (
      userDestBranch &&
      destinationBranchOptions.some(b => b.id === userDestBranch.id)
    ) {
      return userDestBranch
    }
    return destinationBranchOptions.length === 1
      ? destinationBranchOptions[0]!
      : null
  }, [transferOpen, userDestBranch, destinationBranchOptions])

  const remaining = quota?.remaining ?? 0
  const limit = quota?.limit ?? MAIL_REGISTER_DAILY_LIMIT
  const usedToday = quota?.usedToday ?? 0
  const quotaBlocked = !quotaLoading && remaining <= 0

  const [rut, setRut] = useState('')
  const [fromRut, setFromRut] = useState('')
  const [observations, setObservations] = useState('')
  const [contactPhone, setContactPhone] = useState('')
  const [submitAttempted, setSubmitAttempted] = useState(false)
  const [checkingDuplicate, setCheckingDuplicate] = useState(false)
  const [duplicateConfirm, setDuplicateConfirm] =
    useState<MailRegisterDuplicateCheck | null>(null)
  const [registered, setRegistered] = useState<{
    id: string
    code: string
    statusLabel: string
  } | null>(null)

  const [helpAnchor, setHelpAnchor] = useState<HTMLElement | null>(null)

  const handleClose = () => {
    setHelpAnchor(null)
    setRut('')
    setFromRut('')
    setObservations('')
    setContactPhone('')
    setSubmitAttempted(false)
    setUserStore(null)
    setUserBranch(null)
    setTransferOpen(false)
    setUserDestBranch(null)
    setDuplicateConfirm(null)
    setCheckingDuplicate(false)
    setRegistered(null)
    registerMail.reset()
    onClose()
  }

  const rutError = useMemo(() => {
    const t = rut.trim()
    if (!t) {
      return submitAttempted ? getRutFieldError(rut, true) : null
    }
    return getRutFieldError(rut, false)
  }, [rut, submitAttempted])

  const fromRutError = useMemo(() => {
    if (!needsSenderRut) return null
    const t = fromRut.trim()
    if (!t) {
      return submitAttempted ? getRutFieldError(fromRut, true) : null
    }
    return getRutFieldError(fromRut, false)
  }, [needsSenderRut, fromRut, submitAttempted])

  const doRegister = async (allowDuplicate = false) => {
    const created = (await registerMail.mutateAsync({
      toRut: normalizeRutForApi(rut),
      ...(needsSenderRut ? { fromRut: normalizeRutForApi(fromRut) } : {}),
      observations: observations.trim() || undefined,
      contactPhone: contactPhone.trim() || undefined,
      mode: 'onlyReceptor',
      storeId: selectedStoreId,
      ...(selectedBranch?.id ? { branchId: selectedBranch.id } : {}),
      ...(transferOpen && selectedDestBranch?.id
        ? { transferToBranchId: selectedDestBranch.id }
        : {}),
      ...(allowDuplicate ? { allowDuplicate: true } : {})
    })) as { mail?: { _id?: unknown; code?: unknown; transfer?: unknown } }
    if (needsSenderRut && fromRut.trim()) {
      await updateSession({ rut: formatRutOnBlur(fromRut) })
    }
    const mail = created?.mail
    const id = mail?._id != null ? String(mail._id) : ''
    const code = typeof mail?.code === 'string' ? mail.code.trim() : ''
    if (id) {
      setRegistered({
        id,
        code,
        statusLabel: getMailStatusChip({
          isRecived: false,
          isRecivedInStore: false,
          transfer:
            mail?.transfer && typeof mail.transfer === 'object'
              ? (mail.transfer as {
                  status?: string
                  originBranchName?: string
                  destinationBranchName?: string
                })
              : null
        }).label
      })
      return
    }
    handleClose()
  }

  const handleSubmit = async () => {
    setSubmitAttempted(true)
    if (!selectedStoreId) return
    if (branchRequired && !selectedBranch?.id) return
    if (transferOpen) {
      if (!selectedBranch?.id) return
      if (!selectedDestBranch?.id) return
    }
    if (getRutFieldError(rut, true)) return
    if (needsSenderRut && getRutFieldError(fromRut, true)) return

    setCheckingDuplicate(true)
    try {
      const check = await fetchMailRegisterDuplicateCheck(
        selectedStoreId,
        normalizeRutForApi(rut)
      )
      if (check.duplicate) {
        setDuplicateConfirm(check)
        return
      }
      await doRegister()
    } catch (e) {
      // Si falla el chequeo, no bloqueamos el registro: el cupo sigue validándose en POST.
      console.error('duplicate check failed:', e)
      await doRegister()
    } finally {
      setCheckingDuplicate(false)
    }
  }

  const handleConfirmDuplicate = async () => {
    setDuplicateConfirm(null)
    setCheckingDuplicate(true)
    try {
      await doRegister(true)
    } finally {
      setCheckingDuplicate(false)
    }
  }

  const noStores = !storesLoading && storeOptions.length === 0
  const fieldsDisabled =
    quotaBlocked ||
    quotaLoading ||
    storesLoading ||
    noStores ||
    !selectedStoreId ||
    registerMail.isPending ||
    checkingDuplicate ||
    (branchRequired && branchesLoading)
  const submitDisabled =
    fieldsDisabled ||
    quotaError ||
    !selectedStoreId ||
    (branchRequired && !selectedBranch?.id) ||
    (transferOpen && !selectedBranch?.id) ||
    (transferOpen && !selectedDestBranch?.id) ||
    registerMail.isPending ||
    checkingDuplicate ||
    (needsSenderRut && getRutFieldError(fromRut, true) !== null)

  const titleRow = (
    <>
      <Typography
        component="span"
        variant="h6"
        sx={{
          flex: 1,
          fontWeight: 700,
          lineHeight: 1.35,
          textWrap: 'balance'
        }}
      >
        {titleFull}
      </Typography>
      <IconButton
        size="small"
        aria-label="Información sobre registrar correo"
        aria-expanded={Boolean(helpAnchor)}
        onClick={e => setHelpAnchor(e.currentTarget)}
      >
        <InfoOutlinedIcon fontSize="small" />
      </IconButton>
    </>
  )

  const drawerTitleRowWrapper = (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 0.75,
        pr: 0.5
      }}
    >
      {titleRow}
    </Box>
  )

  const bodyFields = (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        gap: 1.5,
        pt: { xs: 0.5, sm: 1 }
      }}
    >
      {singleStore && selectedStore ? (
        <Typography variant="body2" color="text.secondary">
          El paquete queda pendiente de ingreso en{' '}
          <Box component="span" sx={{ fontWeight: 700, color: 'text.primary' }}>
            {selectedStoreLabel}
          </Box>
          .
        </Typography>
      ) : (
        <Autocomplete<MeStoreRow>
          size="small"
          options={storeOptions}
          value={selectedStore}
          onChange={(_, value) => {
            setUserStore(value)
            setUserBranch(null)
          }}
          getOptionLabel={o => o.name?.trim() || o.slug || 'Tienda'}
          isOptionEqualToValue={(a, b) => a.id === b.id}
          disabled={storesLoading || noStores || registerMail.isPending}
          loading={storesLoading}
          noOptionsText={
            storesLoading
              ? 'Cargando tiendas…'
              : 'No hay tiendas con correo habilitado'
          }
          renderInput={params => (
            <TextField
              {...params}
              label="Tienda"
              required
              helperText="Donde quedará pendiente el ingreso del paquete."
            />
          )}
        />
      )}

      {branchRequired || branchOptions.length > 0 || branchesLoading ? (
        <MailBranchPicker
          options={branchOptions}
          value={selectedBranch}
          onChange={value => setUserBranch(value)}
          label="Sucursal"
          required={branchRequired}
          error={submitAttempted && branchRequired && !selectedBranch?.id}
          helperText={
            submitAttempted && branchRequired && !selectedBranch?.id
              ? 'Elige el local donde tú entregarás el correo.'
              : 'Local donde tú entregarás el correo.'
          }
          disabled={
            fieldsDisabled ||
            branchesLoading ||
            !selectedStoreId ||
            branchOptions.length === 0
          }
          loading={branchesLoading}
          emptyText="Sin sucursales"
        />
      ) : null}

      {branchOptions.length > 1 ? (
        <Box>
          <FormControlLabel
            control={
              <Checkbox
                checked={transferOpen}
                onChange={(_, checked) => {
                  setTransferOpen(checked)
                  if (!checked) setUserDestBranch(null)
                }}
                disabled={fieldsDisabled}
              />
            }
            label="Enviar este correo a otra sucursal"
          />
          {transferOpen ? (
            <Stack spacing={1.5} sx={{ mt: 1 }}>
              <Alert severity="info">
                El traslado entre sucursales tiene un costo de{' '}
                <strong>{formatMailTransferFee()}</strong>, que se paga en
                tienda. Después queda en camino a la sucursal de destino.
              </Alert>
              <MailBranchPicker
                options={destinationBranchOptions}
                value={selectedDestBranch}
                onChange={value => setUserDestBranch(value)}
                label="Sucursal de destino"
                required
                error={submitAttempted && !selectedDestBranch?.id}
                helperText={
                  selectedBranch
                    ? 'Hacia dónde irá el paquete después de ingresarlo.'
                    : 'Primero elige el local donde tú entregarás el correo.'
                }
                disabled={fieldsDisabled || !selectedBranch?.id}
              />
            </Stack>
          ) : null}
        </Box>
      ) : null}

      {needsSenderRut ? (
        <>
          <Alert severity="warning">
            Tu cuenta aún no tiene RUT. Indica <strong>tu</strong> RUT emisor
            (no el del receptor); se guardará en tu perfil y no podrás cambiarlo
            después. <Link href="/dashboard/perfil">Ir al perfil</Link>
          </Alert>
          <TextField
            label="Tu RUT emisor"
            placeholder="12.345.678-9"
            value={fromRut}
            onChange={e => setFromRut(e.target.value)}
            onBlur={() => setFromRut(prev => formatRutOnBlur(prev))}
            error={!!fromRutError}
            helperText={
              fromRutError ??
              'Debe ser tu RUT personal, distinto al del receptor. Una sola vez.'
            }
            size="small"
            autoComplete="off"
            disabled={fieldsDisabled}
            required
            inputProps={{ maxLength: 20, inputMode: 'text' }}
          />
        </>
      ) : null}

      <TextField
        label="RUT receptor"
        placeholder="12.345.678-5"
        value={rut}
        onChange={e => {
          setRut(e.target.value)
        }}
        onBlur={() => {
          setRut(prev => formatRutOnBlur(prev))
        }}
        error={!!rutError}
        helperText={
          rutError ??
          (quotaError
            ? 'No se pudo verificar tu cupo. Recarga e inténtalo de nuevo.'
            : quotaBlocked
              ? `Límite diario alcanzado (${limit} correos/día, hora Chile).`
              : !quotaLoading
                ? `Cupo hoy: ${usedToday}/${limit} — te quedan ${remaining}.`
                : undefined)
        }
        size="small"
        autoComplete="off"
        disabled={fieldsDisabled}
        inputProps={{ maxLength: 20, inputMode: 'text' }}
      />

      <TextField
        label="Teléfono del receptor (opcional)"
        placeholder="+56 9 1234 5678"
        value={contactPhone}
        onChange={e =>
          setContactPhone(e.target.value.slice(0, MAIL_CONTACT_PHONE_MAX))
        }
        helperText="Número de quien retira el correo."
        size="small"
        autoComplete="tel"
        disabled={fieldsDisabled}
        inputProps={{
          maxLength: MAIL_CONTACT_PHONE_MAX,
          inputMode: 'tel'
        }}
      />

      <TextField
        label="Comentarios (opcional)"
        placeholder="Ej. descripción del envío…"
        value={observations}
        onChange={e => setObservations(e.target.value.slice(0, OBS_MAX))}
        multiline
        minRows={3}
        size="small"
        fullWidth
        disabled={fieldsDisabled}
        helperText={`${observations.length}/${OBS_MAX}`}
        inputProps={{ maxLength: OBS_MAX }}
      />

      {registerMail.isError && (
        <Alert severity="error">
          {registerMail.error instanceof Error
            ? registerMail.error.message
            : 'Error al registrar correo'}
        </Alert>
      )}
    </Box>
  )

  const successBody = registered ? (
    <Stack spacing={2}>
      <Alert severity="success">
        Correo registrado. Copia el mensaje para enviárselo al receptor por
        WhatsApp.
      </Alert>
      {registered.code ? (
        <Box>
          <Typography variant="caption" color="text.secondary">
            Código
          </Typography>
          <Typography
            sx={{
              fontWeight: 800,
              fontFamily:
                'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
              fontSize: '1.35rem',
              wordBreak: 'break-all'
            }}
          >
            {registered.code}
          </Typography>
        </Box>
      ) : null}
      <CopyMailWhatsAppButton
        mailId={registered.id}
        code={registered.code}
        statusLabel={registered.statusLabel}
        storeName={selectedStore?.name}
        fullWidth
        size="medium"
      />
      <Button
        component={Link}
        href={mailPublicPath(registered.id)}
        variant="outlined"
        fullWidth
      >
        Ver estado
      </Button>
    </Stack>
  ) : null

  /** Botonera tipo móvil (drawer); también usada como columna xs en dialog. */
  const actionsMobileColumn = registered ? (
    <Button fullWidth variant="contained" onClick={handleClose} sx={{ py: 1 }}>
      Listo
    </Button>
  ) : (
    <Stack spacing={1.5} sx={{ width: '100%' }}>
      <Stack direction="row" spacing={1} sx={{ width: '100%' }}>
        <Button
          fullWidth
          onClick={handleClose}
          disabled={registerMail.isPending}
          sx={{ py: 1 }}
        >
          Cancelar
        </Button>
        <Button
          fullWidth
          onClick={handleSubmit}
          variant="contained"
          disabled={submitDisabled}
          sx={{ py: 1, fontWeight: 700 }}
        >
          {registerMail.isPending || checkingDuplicate
            ? checkingDuplicate && !registerMail.isPending
              ? 'Verificando…'
              : 'Registrando…'
            : 'Registrar'}
        </Button>
      </Stack>
      <Button
        component={Link}
        href="/dashboard/mail/registrar-multiples"
        onClick={handleClose}
        color="primary"
        fullWidth
        variant="text"
        disabled={registerMail.isPending || checkingDuplicate}
        sx={{ fontWeight: 700 }}
      >
        Cargar múltiples
      </Button>
    </Stack>
  )

  const popoverHelp = (
    <Popover
      open={Boolean(helpAnchor)}
      anchorEl={helpAnchor}
      onClose={() => setHelpAnchor(null)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      slotProps={{
        paper: {
          sx: { maxWidth: 340, p: 2 }
        }
      }}
    >
      <Typography
        variant="body2"
        color="text.secondary"
        sx={{ lineHeight: 1.55 }}
      >
        {REGISTER_MAIL_HELP_TEXT}
      </Typography>
    </Popover>
  )

  return (
    <>
      <Drawer
        anchor="bottom"
        open={open && !isMdUp}
        onClose={handleClose}
        slotProps={{
          paper: {
            sx: {
              borderTopLeftRadius: 18,
              borderTopRightRadius: 18,
              maxHeight: 'min(92dvh, 640px)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden'
            },
            role: 'dialog',
            'aria-modal': true,
            'aria-label': titleFull
          }
        }}
      >
        <Box
          sx={{
            flexShrink: 0,
            px: 2,
            pt: 1,
            pb: 1.25,
            borderBottom: '1px solid',
            borderColor: 'divider'
          }}
        >
          <Box
            sx={{
              display: 'flex',
              justifyContent: 'center',
              pb: 1
            }}
          >
            <Box
              sx={{
                width: 40,
                height: 4,
                borderRadius: 999,
                bgcolor: 'action.disabledBackground'
              }}
              aria-hidden
            />
          </Box>
          {drawerTitleRowWrapper}
        </Box>
        <Box
          component="section"
          sx={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            px: 2,
            py: 1.75,
            borderBottom: '1px solid',
            borderColor: 'divider'
          }}
        >
          {registered ? successBody : bodyFields}
        </Box>
        <Box sx={{ flexShrink: 0, px: 2, py: 2 }}>{actionsMobileColumn}</Box>
      </Drawer>

      <Dialog
        open={open && isMdUp}
        onClose={handleClose}
        maxWidth="sm"
        fullWidth
        scroll="paper"
        aria-labelledby="register-mail-title"
      >
        <DialogTitle
          id="register-mail-title"
          sx={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 0.75,
            pb: 1.5,
            pr: { xs: 0.5, sm: 1 }
          }}
        >
          {titleRow}
        </DialogTitle>
        <DialogContent dividers>
          {registered ? successBody : bodyFields}
        </DialogContent>
        <DialogActions
          sx={{
            px: 3,
            py: 2,
            flexDirection: { xs: 'column', sm: 'row' },
            alignItems: 'stretch',
            justifyContent: 'space-between',
            gap: { xs: 0, sm: 1 }
          }}
        >
          {registered ? (
            <Button
              variant="contained"
              onClick={handleClose}
              sx={{ ml: { sm: 'auto' } }}
            >
              Listo
            </Button>
          ) : (
            <>
              <Stack
                spacing={1.5}
                sx={{
                  width: '100%',
                  display: { xs: 'flex', sm: 'none' }
                }}
              >
                <Stack direction="row" spacing={1} sx={{ width: '100%' }}>
                  <Button
                    fullWidth
                    onClick={handleClose}
                    disabled={registerMail.isPending}
                    sx={{ py: 1 }}
                  >
                    Cancelar
                  </Button>
                  <Button
                    fullWidth
                    onClick={handleSubmit}
                    variant="contained"
                    disabled={submitDisabled}
                    sx={{ py: 1, fontWeight: 700 }}
                  >
                    {registerMail.isPending || checkingDuplicate
                      ? checkingDuplicate && !registerMail.isPending
                        ? 'Verificando…'
                        : 'Registrando…'
                      : 'Registrar'}
                  </Button>
                </Stack>
                <Button
                  component={Link}
                  href="/dashboard/mail/registrar-multiples"
                  onClick={handleClose}
                  color="primary"
                  fullWidth
                  variant="text"
                  disabled={registerMail.isPending}
                  sx={{ fontWeight: 700 }}
                >
                  Cargar múltiples
                </Button>
              </Stack>

              <Button
                component={Link}
                href="/dashboard/mail/registrar-multiples"
                onClick={handleClose}
                color="primary"
                disabled={registerMail.isPending}
                sx={{ display: { xs: 'none', sm: 'inline-flex' } }}
              >
                Cargar múltiples
              </Button>
              <Box
                sx={{
                  display: { xs: 'none', sm: 'flex' },
                  gap: 1,
                  flexWrap: 'wrap',
                  ml: 'auto'
                }}
              >
                <Button onClick={handleClose} disabled={registerMail.isPending}>
                  Cancelar
                </Button>
                <Button
                  onClick={handleSubmit}
                  variant="contained"
                  disabled={submitDisabled}
                >
                  {registerMail.isPending || checkingDuplicate
                    ? checkingDuplicate && !registerMail.isPending
                      ? 'Verificando…'
                      : 'Registrando…'
                    : 'Registrar'}
                </Button>
              </Box>
            </>
          )}
        </DialogActions>
      </Dialog>

      <Dialog
        open={duplicateConfirm !== null}
        onClose={() =>
          !registerMail.isPending && !checkingDuplicate
            ? setDuplicateConfirm(null)
            : undefined
        }
        aria-labelledby="register-mail-duplicate-title"
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle id="register-mail-duplicate-title">
          Posible correo duplicado
        </DialogTitle>
        <DialogContent>
          <Alert severity="warning" sx={{ mb: 1.5 }}>
            Ya registraste{' '}
            {duplicateConfirm && duplicateConfirm.count === 1
              ? 'un correo'
              : `${duplicateConfirm?.count ?? 0} correos`}{' '}
            hoy a este mismo RUT en esta tienda
            {duplicateConfirm?.latestCode
              ? ` (último código: ${duplicateConfirm.latestCode})`
              : ''}
            .
          </Alert>
          <Typography variant="body2" color="text.secondary">
            ¿Seguro que deseas registrar otro correo a la misma persona?
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button
            onClick={() => setDuplicateConfirm(null)}
            disabled={registerMail.isPending || checkingDuplicate}
          >
            Cancelar
          </Button>
          <Button
            variant="contained"
            color="warning"
            disabled={registerMail.isPending || checkingDuplicate}
            onClick={() => void handleConfirmDuplicate()}
          >
            {registerMail.isPending ? 'Registrando…' : 'Sí, registrar igual'}
          </Button>
        </DialogActions>
      </Dialog>

      {popoverHelp}
    </>
  )
}
