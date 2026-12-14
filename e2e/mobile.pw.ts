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
test('remembers provider keys after reload and forgets them when disabled',async ({page})=>{
  await openApp(page)
  await page.getByRole('link',{name:'API Settings',exact:true}).click()
  const fields=['TOMTOM_API_KEY','GOOGLE_MAPS_API_KEY','OPENWEATHER_API_KEY']
  for (const label of fields) await page.getByLabel(label,{exact:true}).fill('sample-'+label)
  await page.getByRole('checkbox',{name:'Remember API keys on this device'}).check()
  await page.reload()
  for (const label of fields) await expect(page.getByLabel(label,{exact:true})).toHaveValue('sample-'+label)
  await page.getByRole('checkbox',{name:'Remember API keys on this device'}).uncheck()
  await page.reload()
  for (const label of fields) await expect(page.getByLabel(label,{exact:true})).toHaveValue('')
})

test('reports TomTom server failures with the actual status and redacted details',async ({page})=>{
  await page.route('https://api.tomtom.com/search/**',route=>route.fulfill({
    status:500,headers:{'Retry-After':'20','Access-Control-Expose-Headers':'Retry-After'},
    json:{detailedError:{code:'InternalServerError',message:'The server was unable to complete your request for test-secret-key'}}
  }))
  await openApp(page)
  await page.getByRole('link',{name:'API Settings',exact:true}).click()
  const provider=page.locator('.provider').filter({has:page.getByLabel('TOMTOM_API_KEY',{exact:true})})
  await provider.getByLabel('TOMTOM_API_KEY',{exact:true}).fill('test-secret-key')
  await provider.getByRole('button',{name:'Test connection'}).click()
  await expect(provider.getByRole('status')).toContainText('Provider unavailable (HTTP 500)')
  await expect(provider.getByRole('status')).toContainText('InternalServerError')
  await expect(provider.getByRole('status')).toContainText('[redacted]')
})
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
    expect(request.options.departAt).toBe('now')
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

test('Chennai loads confirmed stops without exposing scheduling or priority fields',async ({page})=>{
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
  const cards=page.locator('.stop-card')
  await expect(cards).toHaveCount(5)
  const card=cards.first()
  if (!(await card.evaluate((element:HTMLDetailsElement)=>element.open))) await card.locator('summary').click()
  for (const label of ['Earliest service time','Arrival deadline','Departure date and time','Service (min)','Priority']) {
    await expect(page.getByLabel(label)).toHaveCount(0)
  }
  await expect(page.locator('input[type="datetime-local"]')).toHaveCount(0)
  await expect(card.getByLabel('Destination name')).toHaveValue('Adyar')
  const widths=await page.evaluate(()=>{
    const root=document.documentElement
    const fields=[...document.querySelectorAll('input,select')].filter(field=>field.getClientRects().length)
    return {page:root.scrollWidth,viewport:root.clientWidth,fields:fields.every(field=>{
      const box=field.getBoundingClientRect(), parent=field.parentElement!.getBoundingClientRect()
      return box.left>=parent.left-1 && box.right<=parent.right+1
    })}
  })
  expect(widths.page).toBeLessThanOrEqual(widths.viewport)
  expect(widths.fields).toBe(true)
  await expect(page.getByRole('button',{name:'Optimize route'})).toBeEnabled()
})
