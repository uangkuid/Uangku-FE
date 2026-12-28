import { describe, it, expect } from 'vitest'

import { mount } from '@vue/test-utils'
import OraTextField from '../OraTextField.vue'

describe('OraTextField', () => {
  it('describes the input with the supporting text until there is an error', async () => {
    const field = mount(OraTextField, {
      props: { id: 'email', label: 'Email', modelValue: '', supportingText: 'Hint' },
    })
    expect(field.get('input').attributes('aria-describedby')).toBe('email-supporting')

    await field.setProps({ error: 'Email is required' })
    expect(field.get('input').attributes('aria-describedby')).toBe('email-error email-supporting')
    expect(field.get('[role="alert"]').text()).toBe('Email is required')
    expect(field.text()).toContain('Hint')
  })

  it('swaps the hint for the error on a floating field', async () => {
    const field = mount(OraTextField, {
      props: {
        id: 'email',
        label: 'Email',
        modelValue: '',
        variant: 'filled',
        supportingText: 'Hint',
        error: 'Email is required',
      },
    })
    expect(field.get('input').attributes('aria-describedby')).toBe('email-error')
    expect(field.text()).not.toContain('Hint')
  })
})

describe('OraTextField, stacked', () => {
  it('sizes the field and shows the information, hint and counter lines', () => {
    const field = mount(OraTextField, {
      props: {
        id: 'name',
        label: 'Name',
        modelValue: 'Ayu',
        size: 'small',
        information: 'Visible to family',
        supportingText: 'Hint',
        success: true,
      },
      attrs: { maxlength: 20 },
    })
    expect(field.get('div.relative').classes()).toContain('h-10')
    expect(field.text()).toContain('Visible to family')
    expect(field.text()).toContain('3/20')
    expect(field.get('input').attributes('aria-describedby')).toBe(
      'name-information name-supporting',
    )
  })

  it('wraps a long value in a field that grows with it', () => {
    const field = mount(OraTextField, {
      props: { id: 'key', label: 'Key', modelValue: 'ORATA-ABC123', multiline: true },
      attrs: { class: 'tabular-nums', readonly: true },
    })

    expect(field.get('textarea').element.value).toBe('ORATA-ABC123')
    expect(field.get('div.relative').classes()).toContain('min-h-14')
    // The unseen copy that sets the height: the same text in the same font.
    const copy = field.get('span[aria-hidden="true"].invisible')
    expect(copy.element.textContent).toBe('ORATA-ABC123')
    expect(copy.classes()).toContain('tabular-nums')
  })

  it('clears the value with the clear button', async () => {
    const field = mount(OraTextField, {
      props: {
        id: 'name',
        label: 'Name',
        modelValue: 'Ayu',
        clearable: true,
        'onUpdate:modelValue': (value: string | undefined) => field.setProps({ modelValue: value }),
      },
    })
    await field.get('button[aria-label="Clear"]').trigger('click')
    expect(field.get('input').element.value).toBe('')
    expect(field.find('button[aria-label="Clear"]').exists()).toBe(false)
  })

  it('shows prefix and suffix text', () => {
    const field = mount(OraTextField, {
      props: { id: 'amount', label: 'Amount', modelValue: '', prefixText: 'Rp', suffixText: 'IDR' },
    })
    expect(field.text()).toContain('Rp')
    expect(field.text()).toContain('IDR')
  })

  it('locks the input until the user unlocks it', async () => {
    const field = mount(OraTextField, {
      props: { id: 'key', label: 'Key', modelValue: 'abc', locked: true, clearable: true },
    })
    expect(field.get('input').attributes('readonly')).toBeDefined()
    expect(field.find('button[aria-label="Clear"]').exists()).toBe(false)

    await field.get('button').trigger('click')
    expect(field.emitted('unlock')).toHaveLength(1)
  })

  it('cannot be unlocked while disabled', () => {
    const field = mount(OraTextField, {
      props: { id: 'key', label: 'Key', modelValue: 'abc', locked: true, disabled: true },
    })
    expect(field.get('button').attributes('disabled')).toBeDefined()
  })

  it('moves focus back to the input after clearing', async () => {
    const field = mount(OraTextField, {
      attachTo: document.body,
      props: { id: 'name', label: 'Name', modelValue: 'Ayu', clearable: true },
    })
    await field.get('button[aria-label="Clear"]').trigger('click')
    expect(document.activeElement).toBe(field.get('input').element)
    field.unmount()
  })
})

describe('OraTextField with a floating label', () => {
  it('floats the label while the field has focus or a value', async () => {
    const field = mount(OraTextField, {
      props: { id: 'name', label: 'Name', modelValue: '', variant: 'filled' },
    })
    const label = field.get('label')
    expect(label.attributes('for')).toBe('name')
    expect(label.classes()).toContain('text-body-large')

    await field.get('input').trigger('focus')
    expect(label.classes()).toContain('text-body-small')

    await field.get('input').trigger('blur')
    expect(label.classes()).toContain('text-body-large')

    await field.setProps({ modelValue: 'Ayu' })
    expect(label.classes()).toContain('text-body-small')
  })

  it('opens a notch in the outline only for a floated label', async () => {
    const field = mount(OraTextField, {
      props: { id: 'name', label: 'Name', modelValue: '', variant: 'outlined' },
    })
    expect(field.get('legend').classes()).toContain('max-w-0')

    await field.setProps({ modelValue: 'Ayu' })
    expect(field.get('legend').classes()).toContain('max-w-full')
  })

  it('keeps the label up on inputs that show their format', () => {
    const field = mount(OraTextField, {
      props: { id: 'date', label: 'Date', modelValue: '', variant: 'outlined' },
      attrs: { type: 'date' },
    })

    expect(field.get('label').classes()).toContain('text-body-small')
  })
})
