import { useEffect, useRef, useState } from 'react'
import { MapContainer, TileLayer, CircleMarker, Polygon, Tooltip, useMapEvents } from 'react-leaflet'
import { Activity, Camera, Check, ClipboardList, Copy, Send, ShieldCheck } from 'lucide-react'

import 'leaflet/dist/leaflet.css'
import './resident.css'
import { lookupResidentReport, submitResidentReport } from './residentApi'
import { BULIHAN_BOUNDARY_STATUS, bulihanApproximateBoundary } from './data/bulihanBoundary'

const trackingStorageKey = 'bulihan-resident-report-codes'
const mapCenter = [14.8585, 120.802]
const needs = ['Rescue', 'Evacuation', 'Medical', 'Food', 'Water', 'Shelter', 'Other']
const reportSteps = ['Contact', 'Incident', 'Location', 'Review']
const initialReportForm = {
  reporter_name: '',
  reporter_contact: '',
  people_affected: '1',
  need_type: '',
  landmark: '',
  privacy_acknowledged: false,
}

const savedTrackingCodes = () => {
  try {
    const stored = JSON.parse(window.localStorage.getItem(trackingStorageKey) || '[]')
    return Array.isArray(stored) ? [...new Set(stored.filter((item) => typeof item === 'string'))] : []
  } catch {
    return []
  }
}

function PinPicker({ position, onChange }) {
  useMapEvents({
    click(event) {
      onChange([event.latlng.lat, event.latlng.lng])
    },
  })
  return position
    ? <CircleMarker center={position} radius={9} pathOptions={{ color: '#b34135', fillColor: '#e26a50', fillOpacity: 0.9, weight: 3 }} />
    : null
}

function CameraCapture({ onCapture, photo }) {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const [cameraError, setCameraError] = useState('')
  const [cameraReady, setCameraReady] = useState(false)

  useEffect(() => {
    let active = true
    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera access is not available here. Open this site over HTTPS or localhost and allow camera access.')
        return
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false,
        })
        if (!active) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        streamRef.current = stream
        videoRef.current.srcObject = stream
        await videoRef.current.play()
        setCameraReady(true)
      } catch {
        setCameraError('Camera permission is needed to submit a report. Allow camera access in your browser settings, then reload this page.')
      }
    }

    startCamera()
    return () => {
      active = false
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
  }, [])

  const capture = () => {
    const video = videoRef.current
    if (!video?.videoWidth || !video.videoHeight) {
      setCameraError('The camera is not ready yet. Wait for the preview and try again.')
      return
    }
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 1280 / video.videoWidth, 960 / video.videoHeight)
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)

    let quality = 0.82
    let photoDataUrl = canvas.toDataURL('image/jpeg', quality)
    while (photoDataUrl.length > 5_500_000 && quality > 0.4) {
      quality -= 0.1
      photoDataUrl = canvas.toDataURL('image/jpeg', quality)
    }
    if (photoDataUrl.length > 5_500_000) {
      setCameraError('This photo is too large to submit. Move closer and retake it.')
      return
    }
    setCameraError('')
    onCapture(photoDataUrl)
  }

  const retake = () => {
    setCameraError('')
    onCapture('')
  }

  return <div className="resident-camera">
    <video ref={videoRef} className={photo ? 'resident-video hidden' : 'resident-video'} playsInline muted aria-label="Live camera preview" />
    {photo && <img className="resident-photo-preview" src={photo} alt="Captured incident photo" />}
    <div className="resident-camera-actions">
      <button className="resident-button resident-button-secondary" type="button" onClick={photo ? retake : capture} disabled={!cameraReady}>
        <Camera size={17} /> {photo ? 'Retake photo' : cameraReady ? 'Take photo' : 'Starting camera…'}
      </button>
      {photo && <span className="resident-success"><Check size={15} /> Camera photo attached</span>}
    </div>
    {cameraError && <p className="resident-error" role="alert">{cameraError}</p>}
  </div>
}

function ResidentPortal() {
  const [page, setPage] = useState('report')
  const [reportStep, setReportStep] = useState(0)
  const [reportForm, setReportForm] = useState(initialReportForm)
  const [position, setPosition] = useState(null)
  const [photo, setPhoto] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [createdReport, setCreatedReport] = useState(null)
  const [trackingCodes, setTrackingCodes] = useState(savedTrackingCodes)
  const [reports, setReports] = useState([])
  const [reportsLoading, setReportsLoading] = useState(false)
  const [lookupCode, setLookupCode] = useState('')
  const [lookupError, setLookupError] = useState('')
  const [copied, setCopied] = useState(false)
  const stepContentRef = useRef(null)
  const stepperRef = useRef(null)

  useEffect(() => {
    window.localStorage.setItem(trackingStorageKey, JSON.stringify(trackingCodes))
  }, [trackingCodes])

  useEffect(() => {
    if (page !== 'reports') return
    let active = true
    Promise.all(trackingCodes.map(async (code) => {
      try {
        return { ...await lookupResidentReport(code), trackingCode: code }
      } catch (error) {
        return { trackingCode: code, error: error.message }
      }
    })).then((items) => {
      if (active) setReports(items)
    }).finally(() => {
      if (active) setReportsLoading(false)
    })
    return () => {
      active = false
    }
  }, [page, trackingCodes])

  const handleReportFieldChange = (event) => {
    const { name, type, value, checked } = event.target
    setReportForm((current) => ({
      ...current,
      [name]: type === 'checkbox' ? checked : value,
    }))
  }

  const advanceReportStep = () => {
    setFormError('')
    const controls = stepContentRef.current?.querySelectorAll('input, select, textarea') ?? []
    for (const control of controls) {
      if (!control.reportValidity()) return
    }
    if (reportStep === 2 && !position) {
      setFormError('Tap the map to place a pin at the incident location.')
      return
    }
    setReportStep((current) => Math.min(current + 1, reportSteps.length - 1))
    stepperRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const returnToPreviousStep = () => {
    setFormError('')
    setReportStep((current) => Math.max(current - 1, 0))
    stepperRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const submitReport = async (event) => {
    event.preventDefault()
    if (reportStep !== reportSteps.length - 1) {
      advanceReportStep()
      return
    }
    setSubmitting(true)
    setFormError('')
    setCreatedReport(null)
    try {
      if (!position) throw new Error('Tap the map to place a pin at the incident location.')
      if (!photo) throw new Error('Take a photo with the camera before submitting.')
      const result = await submitResidentReport({
        reporter_name: reportForm.reporter_name.trim(),
        reporter_contact: reportForm.reporter_contact.trim(),
        location_latitude: position[0],
        location_longitude: position[1],
        landmark: reportForm.landmark.trim(),
        people_affected: Number(reportForm.people_affected),
        need_type: reportForm.need_type,
        photo_data_url: photo,
        privacy_acknowledged: reportForm.privacy_acknowledged,
      })
      setTrackingCodes((current) => [...new Set([...current, result.trackingCode])])
      setCreatedReport(result)
      setPosition(null)
      setPhoto('')
      setReportForm(initialReportForm)
      setReportStep(0)
    } catch (error) {
      setFormError(error.message || 'The report could not be submitted. Check the form and try again.')
    } finally {
      setSubmitting(false)
    }
  }

  const lookupAnotherReport = async (event) => {
    event.preventDefault()
    setLookupError('')
    const code = lookupCode.trim()
    try {
      await lookupResidentReport(code)
      setReportsLoading(true)
      setTrackingCodes((current) => [...new Set([...current, code])])
      setLookupCode('')
    } catch (error) {
      setLookupError(error.message || 'Could not find that report. Check the tracking code and try again.')
    }
  }

  const copyTrackingCode = async () => {
    try {
      await navigator.clipboard.writeText(createdReport.trackingCode)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return <main className="resident-shell">
    <header className="resident-header">
      <a className="resident-brand" href={`${import.meta.env.BASE_URL}`}>
        <span className="resident-brand-mark"><Activity size={21} /></span>
        <span><small>MALOLOS CDRRMO</small><strong>Barangay Bulihan</strong></span>
      </a>
      <a className="resident-staff-link" href={`${import.meta.env.BASE_URL}staff`}>Staff sign-in</a>
    </header>

    <section className="resident-hero">
      <p className="resident-eyebrow">COMMUNITY REPORTING · BULIHAN ONLY</p>
      <h1>Request help or report an incident</h1>
      <p>Submit a location, the number of people affected, the type of need, and a camera photo. Authorized staff review each report before it can be used for response planning.</p>
      <div className="resident-prototype-note"><ShieldCheck size={16} /> Prototype portal. For immediate emergencies, contact local emergency services directly.</div>
    </section>

    <nav className="resident-tabs" aria-label="Resident pages">
      <button className={page === 'report' ? 'active' : ''} onClick={() => setPage('report')}><Send size={16} /> Submit a report</button>
      <button className={page === 'reports' ? 'active' : ''} onClick={() => { setReportsLoading(true); setPage('reports') }}><ClipboardList size={16} /> My reports <span>{trackingCodes.length}</span></button>
    </nav>

    {page === 'report' && <section className="resident-card">
      <form className="resident-form" onSubmit={submitReport}>
        <nav className="resident-stepper" aria-label="Report progress" ref={stepperRef}>
          <ol>
            {reportSteps.map((label, index) => (
              <li key={label} className={index === reportStep ? 'active' : index < reportStep ? 'complete' : ''} aria-current={index === reportStep ? 'step' : undefined}>
                <span className="resident-step-number">{index + 1}</span>
                <span className="resident-step-label">{label}</span>
              </li>
            ))}
          </ol>
        </nav>

        <div className="resident-step-content" ref={stepContentRef} aria-live="polite">
          {reportStep === 0 && <>
            <div className="resident-step-heading"><h2>Your contact details</h2><p>How can responders identify and contact you about this report?</p></div>
            <label>Your name<input name="reporter_name" autoComplete="name" minLength="2" maxLength="120" value={reportForm.reporter_name} onChange={handleReportFieldChange} required /></label>
            <label>Contact number<input name="reporter_contact" type="tel" autoComplete="tel" inputMode="tel" maxLength="24" placeholder="e.g. 09xx xxx xxxx" value={reportForm.reporter_contact} onChange={handleReportFieldChange} required /></label>
          </>}

          {reportStep === 1 && <>
            <div className="resident-step-heading"><h2>Incident details</h2><p>Tell us how many residents are affected and what help is needed.</p></div>
            <label>Number of affected residents<input name="people_affected" type="number" min="1" max="10000" step="1" value={reportForm.people_affected} onChange={handleReportFieldChange} required /></label>
            <label>Type of need<select name="need_type" value={reportForm.need_type} onChange={handleReportFieldChange} required><option value="" disabled>Select the most urgent need</option>{needs.map((need) => <option key={need}>{need}</option>)}</select></label>
          </>}

          {reportStep === 2 && <>
            <div className="resident-step-heading"><h2>Pin the location</h2><p>Tap the map as close as possible to the incident and describe a nearby landmark.</p></div>
            <div className="resident-map-wrap">
              <MapContainer center={mapCenter} zoom={14} scrollWheelZoom={false}>
                <TileLayer
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                  referrerPolicy="origin"
                  url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                />
                <Polygon
                  positions={bulihanApproximateBoundary}
                  pathOptions={{ color: '#7659a4', weight: 3, opacity: 0.9, dashArray: '8 7', fillColor: '#7659a4', fillOpacity: 0.04 }}
                >
                  <Tooltip sticky>{BULIHAN_BOUNDARY_STATUS}</Tooltip>
                </Polygon>
                <PinPicker position={position} onChange={setPosition} />
              </MapContainer>
              <p className="resident-map-status">{position ? `Pin set: ${position[0].toFixed(5)}, ${position[1].toFixed(5)}` : 'Tap the map to place a pin.'} The dashed outline is approximate and does not block reports. Staff must confirm the location is within Bulihan.</p>
            </div>
            <label>Landmark or directions<textarea name="landmark" rows="3" maxLength="300" placeholder="Nearby street, house, building, or directions for responders" value={reportForm.landmark} onChange={handleReportFieldChange} required /></label>
          </>}

          {reportStep === 3 && <>
            <div className="resident-step-heading"><h2>Review and submit</h2><p>Take a camera photo, review the details, and consent before sending.</p></div>
            <CameraCapture onCapture={setPhoto} photo={photo} />
            <dl className="resident-review-summary">
              <div><dt>Reporter</dt><dd>{reportForm.reporter_name} · {reportForm.reporter_contact}</dd></div>
              <div><dt>Incident</dt><dd>{reportForm.people_affected} affected · {reportForm.need_type}</dd></div>
              <div><dt>Location</dt><dd>{position ? `${position[0].toFixed(5)}, ${position[1].toFixed(5)}` : 'Pin not set'} · {reportForm.landmark}</dd></div>
            </dl>
            <div className="resident-privacy">
              <strong>Privacy notice</strong>
              <p>Your name, contact number, location, affected-resident count, need, and photo are stored for authorized CDRRMO and Barangay Bulihan personnel to verify and coordinate this report. Your report stays pending until staff review it. Do not include identity documents or unrelated private information. The tracking code is a private key: anyone with it can view this report’s status.</p>
              <label className="resident-consent"><input name="privacy_acknowledged" type="checkbox" checked={reportForm.privacy_acknowledged} onChange={handleReportFieldChange} required /> I have read this notice and consent to submit this information for response coordination.</label>
            </div>
          </>}
        </div>

        {formError && <p className="resident-error" role="alert">{formError}</p>}
        <div className="resident-step-actions">
          <button className="resident-button resident-button-secondary" type="button" onClick={returnToPreviousStep} disabled={reportStep === 0 || submitting}>Back</button>
          {reportStep < reportSteps.length - 1
            ? <button className="resident-button resident-button-primary" type="button" onClick={advanceReportStep}>Next</button>
            : <button className="resident-button resident-button-primary resident-submit" type="submit" disabled={submitting}>
              <Send size={17} /> {submitting ? 'Submitting report…' : 'Submit report'}
            </button>}
        </div>
      </form>

      {createdReport && <section className="resident-created" aria-live="polite">
        <Check size={21} />
        <div><h2>Report received · {createdReport.report.reference}</h2><p>Status: <strong>Pending verification</strong>. Save this private tracking code to check updates or rejection reasons.</p>
          <div className="resident-code-row"><code>{createdReport.trackingCode}</code><button className="resident-button resident-button-secondary" type="button" onClick={copyTrackingCode}><Copy size={15} /> {copied ? 'Copied' : 'Copy code'}</button></div>
        </div>
      </section>}
    </section>}

    {page === 'reports' && <section className="resident-card resident-reports">
      <div className="resident-section-heading"><span><ClipboardList size={18} /></span><div><h2>Reports saved on this device</h2><p>There are no resident accounts. Your private tracking codes stay in this browser; save a code to check a report on another device.</p></div></div>
      {reportsLoading && <p className="resident-muted">Loading saved reports…</p>}
      {!reportsLoading && reports.map((item) => (
        <article className="resident-report-item" key={item.trackingCode}>
          {item.error
            ? <p className="resident-error">{item.error}</p>
            : <><div className="resident-report-top"><strong>{item.report.reference}</strong><span className={`resident-status ${item.report.verification_status === 'Rejected' ? 'rejected' : item.report.verification_status === 'Verified' ? 'verified' : ''}`}>{item.report.verification_status}</span></div>
              <p>{item.report.need_type} · {item.report.barangay} · Submitted {new Date(item.report.submitted_at).toLocaleString()}</p>
              {item.report.rejection_reason && <p className="resident-rejection"><strong>Reason:</strong> {item.report.rejection_reason}</p>}
              <details><summary>Show private tracking code</summary><code>{item.trackingCode}</code></details></>}
        </article>
      ))}
      {!reportsLoading && reports.length === 0 && <p className="resident-empty">No saved reports yet. Submit a report or enter a tracking code below.</p>}
      <form className="resident-lookup" onSubmit={lookupAnotherReport}>
        <label>Track a report with its private code<input value={lookupCode} onChange={(event) => setLookupCode(event.target.value)} autoComplete="off" required /></label>
        <button className="resident-button resident-button-primary" type="submit">Add report</button>
      </form>
      {lookupError && <p className="resident-error" role="alert">{lookupError}</p>}
    </section>}

    <footer className="resident-footer">Barangay Bulihan, Malolos · In-system status updates only · No SMS or email notifications</footer>
  </main>
}

export default ResidentPortal
