import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import CumulativeChart from '../CumulativeChart.vue'

function mountChart(count: number, props: { hidden?: boolean } = {}) {
  const totals = Array.from({ length: count }, (_, day) => day * 100)
  return mount(CumulativeChart, {
    props: {
      days: totals.map((_, day) => `${day + 1} Jan`),
      income: totals,
      spending: totals,
      max: 4000,
      ticks: ['4 rb', '2 rb', '0'],
      label: 'Totals',
      initialDay: count - 1,
      ...props,
    },
  })
}

const named = (wrapper: ReturnType<typeof mountChart>) =>
  wrapper
    .findAll('span.top-2\\.5')
    .filter((label) => (label.element as HTMLElement).style.display !== 'none')
    .map((label) => label.text())

describe('CumulativeChart', () => {
  it('names only the days there is room for, and always the selected one', async () => {
    const wrapper = mountChart(31)
    expect(named(wrapper)).toEqual([
      '1 Jan',
      '6 Jan',
      '11 Jan',
      '16 Jan',
      '21 Jan',
      '26 Jan',
      '31 Jan',
    ])

    await wrapper.findAll('[role="radio"]')[12]!.trigger('click')
    expect(named(wrapper)).toEqual(['1 Jan', '6 Jan', '13 Jan', '21 Jan', '26 Jan', '31 Jan'])
  })

  it('names every day of a week', () => {
    expect(named(mountChart(8))).toHaveLength(8)
  })

  it('names every other day of a week on a phone, and always the last', async () => {
    const wrapper = mountChart(8)
    await wrapper.findAll('[role="radio"]')[4]!.trigger('click')

    const onPhone = wrapper
      .findAll('span.top-2\\.5')
      .filter((label) => !label.classes().includes('max-sm:hidden'))
      .map((label) => label.text())
    expect(onPhone).toEqual(['1 Jan', '3 Jan', '5 Jan', '8 Jan'])
  })

  it('draws a single day', () => {
    const wrapper = mountChart(1)

    expect(wrapper.html()).not.toContain('NaN')
    expect(wrapper.html()).not.toContain('Infinity')
  })

  it('hides the scale together with the amounts', () => {
    expect(mountChart(8).text()).toContain('4 rb')
    expect(mountChart(8, { hidden: true }).text()).not.toContain('4 rb')
  })
})
