import {expect,test,type Page} from '@playwright/test'

async function openApp(page:Page) {
  await page.route('https://tile.openstreetmap.org/**',route=>route.abort())
  await page.goto('./')
}
async function enterKey(page:Page) {
  await page.getByRole('link',{name:'API Settings',exact:true}).click()
  await page.getByLabel('TOMTOM_API_KEY',{exact:true}).fill('mock-browser-test')
  await page.getByRole('link',{name:'Dashboard',exact:true}).click()
}
const addressResult=(id:string,address:string,lat:number,lon:number)=>({id,address:{freeformAddress:address},position:{lat,lon}})

test('debounces searches, confirms a destination and clears an edited marker',async ({page})=>{
  const queries:string[]=[]
  await page.route('https://api.tomtom.com/search/**',route=>{
    const path=decodeURIComponent(new URL(route.request().url()).pathname)
    queries.push(path)
    return route.fulfill({json:{results:[addressResult('a','Adyar, Chennai, Tamil Nadu',13.001,80.251)]}})
  })
  await openApp(page)
  await page.getByRole('button',{name:'Live mode'}).click()
  await enterKey(page)
  const stop=page.locator('.stop-card')
  await stop.getByRole('textbox',{name:'Address',exact:true}).fill('Ada wrong')
  await stop.getByRole('textbox',{name:'Address',exact:true}).fill('Adyar, Chennai')
  await stop.getByRole('button',{name:/Adyar, Chennai, Tamil Nadu/}).click()
  await expect(stop.locator(':scope > summary')).toContainText('Coordinates confirmed')
  await expect(page.locator('.leaflet-marker-icon')).toHaveCount(1)
  expect(queries).toHaveLength(1)
  expect(queries[0]).toContain('Adyar, Chennai')
  await stop.getByRole('textbox',{name:'Address',exact:true}).fill('New address')
  await expect(stop.locator(':scope > summary')).not.toContainText('Coordinates confirmed')
  await expect(page.locator('.leaflet-marker-icon')).toHaveCount(0)
})

test('Optimize resolves unique addresses, highlights ambiguous stops and continues after selection',async ({page})=>{
  let matrixRequests=0
  await page.route('https://api.tomtom.com/routing/matrix/2?*',route=>{
    matrixRequests++
    const request=route.request().postDataJSON()
    expect(request.origins).toHaveLength(2)
    expect(request.destinations).toHaveLength(2)
    return route.fulfill({json:{data:[
      {originIndex:0,destinationIndex:1,routeSummary:{travelTimeInSeconds:600,lengthInMeters:2400}},
      {originIndex:1,destinationIndex:0,routeSummary:{travelTimeInSeconds:630,lengthInMeters:2500}}
    ],statistics:{totalCount:4}}})
  })
  await page.route('https://api.tomtom.com/search/**',route=>{
    const start=route.request().url().includes('Starting')
    return route.fulfill({json:{results:start?[addressResult('s','Starting place, Chennai',13.05,80.24)]:[
      addressResult('a','First result, Chennai',13.01,80.25),addressResult('b','Second result, Chennai',13.02,80.26)
    ]}})
  })
  await page.route('https://api.tomtom.com/routing/**',route=>{
    if (new URL(route.request().url()).pathname==='/routing/matrix/2') return route.fallback()
    expect(matrixRequests).toBe(1)
    const path=new URL(route.request().url()).pathname.split('/').at(-2)!
    const points=path.split(':').map(pair=>{const [latitude,longitude]=pair.split(',').map(Number);return {latitude,longitude}})
    return route.fulfill({json:{routes:[{summary:{travelTimeInSeconds:600,lengthInMeters:2400,trafficDelayInSeconds:25,noTrafficTravelTimeInSeconds:575},legs:[{points}]}]}})
  })
  await page.route('https://api.tomtom.com/traffic/**',route=>route.fulfill({json:{incidents:[]}}))
  await openApp(page)
  await page.getByRole('button',{name:'Live mode'}).click()
  await enterKey(page)
  const stop=page.locator('.stop-card')
  await page.locator('.start-card').getByRole('textbox',{name:'Address',exact:true}).fill('Starting place')
  await stop.getByRole('textbox',{name:'Address',exact:true}).fill('Ambiguous destination')
  await page.getByRole('button',{name:'Optimize route'}).evaluate(button=>{button.click();button.click()})
  await expect(stop.getByRole('alert')).toContainText('Multiple matches')
  await expect(page.locator('.start-card')).toContainText('Coordinates confirmed')
  await stop.getByRole('button',{name:/First result, Chennai/}).click()
  await expect(page.getByRole('heading',{name:'Journey timeline'})).toBeVisible()
  await expect(page.locator('.leaflet-overlay-pane path.leaflet-interactive').first()).toBeAttached()
  await expect(page.locator('.leaflet-marker-icon')).toHaveCount(2)
  await expect(page.getByText('OpenWeather key is not configured.',{exact:true})).toBeVisible()
  await expect(page.getByText('4 matrix elements',{exact:true})).toBeVisible()
})

test('Chennai uses native date fields without overflow and preserves optional deadlines',async ({page})=>{
  const names=['Mogappair West','Adyar','Kilpauk','Kotturpuram','Sholinganallur','Tambaram']
  await page.route('https://api.tomtom.com/search/**',route=>{
    const url=new URL(route.request().url())
    expect(url.searchParams.get('countrySet')).toBe('IN')
    const index=names.findIndex(name=>decodeURIComponent(url.pathname).includes(name))
    const name=names[index]
    return route.fulfill({json:{results:[
      addressResult('main',name+', Chennai, Tamil Nadu',13+index/100,80.25),
      addressResult('near',name+' Main Road, Chennai, Tamil Nadu',13+index/100,80.26)
    ]}})
  })
  await openApp(page)
  await enterKey(page)
  await page.getByRole('button',{name:'Load Chennai Test Route'}).click()
  await expect(page.locator('.leaflet-marker-icon')).toHaveCount(6,{timeout:12000})
  const departure=page.getByLabel(/Departure date and time \(Asia\/Kolkata\)/)
  const expected=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata',dateStyle:'short',timeStyle:'short'}).format(Date.now()+10*60000).replace(' ','T')
  expect(Math.abs(Date.parse((await departure.inputValue())+'+05:30')-Date.parse(expected+'+05:30'))).toBeLessThanOrEqual(60000)
  const cards=page.locator('.stop-card')
  await expect(cards).toHaveCount(5)
  const card=cards.first()
  if (!(await card.evaluate((element:HTMLDetailsElement)=>element.open))) await card.locator('summary').click()
  await expect(card.getByLabel('Arrival deadline')).toHaveValue('')
  await expect(card.getByLabel('Earliest service time')).toHaveValue('')
  await expect(card.getByLabel('Service (min)')).toHaveValue('10')
  await card.getByLabel('Priority').selectOption('High')
  await expect(card.getByLabel('Priority')).toHaveValue('High')
  const deadline='2020-01-01T09:00'
  await card.getByLabel('Arrival deadline').fill(deadline)
  await page.getByRole('button',{name:'Optimize route'}).click()
  await expect(card.getByRole('alert')).toContainText('Arrival deadline must be after departure.')
  await expect(card.getByLabel('Arrival deadline')).toHaveValue(deadline)
  const widths=await page.evaluate(()=>{
    const root=document.documentElement
    const fields=[...document.querySelectorAll('input[type="datetime-local"],select')].filter(field=>field.getClientRects().length)
    return {page:root.scrollWidth,viewport:root.clientWidth,fields:fields.every(field=>{
      const box=field.getBoundingClientRect(), parent=field.parentElement!.getBoundingClientRect()
      return box.left>=parent.left-1 && box.right<=parent.right+1
    })}
  })
  expect(widths.page).toBeLessThanOrEqual(widths.viewport)
  expect(widths.fields).toBe(true)
  await expect(page.getByRole('button',{name:'Optimize route'})).toBeEnabled()
})
