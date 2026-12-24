import { useId } from 'react'

const GATEWAYS = [
  { value: 'razorpay', name: 'Razorpay', detail: 'UPI, cards, netbanking, wallets' },
  { value: 'phonepe', name: 'PhonePe', detail: 'UPI and PhonePe wallet' },
  { value: 'paytm', name: 'Paytm', detail: 'Paytm wallet, UPI, cards' },
]

// Calm radio list for choosing a payment gateway. Real radio inputs give
// keyboard support (arrow keys / tab) and screen-reader semantics for
// free; the visible row is the label. Styles: .gateway-* in index.css.
export default function GatewaySelector({ value, onChange, disabled = false }) {
  // Unique group name per instance so several selectors on one page
  // (e.g. one per booking in My Bookings) never share a radio group.
  const groupName = useId()
  return (
    <fieldset className="gateway-selector" disabled={disabled}>
      <legend className="gateway-label">Pay with</legend>
      <div className="gateway-options">
        {GATEWAYS.map((gateway) => {
          const selected = value === gateway.value
          return (
            <label
              key={gateway.value}
              className={`gateway-option${selected ? ' gateway-option-selected' : ''}${disabled ? ' gateway-option-disabled' : ''}`}
            >
              <input
                className="gateway-radio"
                type="radio"
                name={groupName}
                value={gateway.value}
                checked={selected}
                disabled={disabled}
                onChange={() => onChange(gateway.value)}
              />
              <span className="gateway-option-text">
                <span className="gateway-option-name">{gateway.name}</span>
                <span className="gateway-option-detail">{gateway.detail}</span>
              </span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
