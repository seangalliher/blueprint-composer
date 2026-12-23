# Read one uncomplicated demo line through Dataverse virtual tables. No record identifiers in the result.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][ValidatePattern('^https://[A-Za-z0-9-]+\.crm[0-9]*\.dynamics\.com/?$')][string]$Environment,
  [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9]{1,4}$')][string]$Company,
  [Parameter(Mandatory)][ValidatePattern('^[A-Za-z0-9_-]{1,35}$')][string]$PurchaseOrder,
  [Parameter(Mandatory)][ValidatePattern('^[A-Za-z0-9_-]{1,35}$')][string]$Lot
)
$ErrorActionPreference = 'Stop'
function Read-DemoLine([string]$Table, [string[]]$Fields, [hashtable]$Keys) {
  $columns = ($Fields | ForEach-Object { "<attribute name='mserp_$_'/>" }) -join ''
  $Keys['dataareaid'] = $Company
  $conditions = ($Keys.GetEnumerator() | ForEach-Object { "<condition attribute='mserp_$($_.Key)' operator='eq' value='$($_.Value)'/>" }) -join ''
  $xml = "<fetch><entity name='mserp_$Table'>$columns<filter>$conditions</filter></entity></fetch>"
  $output = @(pac org fetch --environment $Environment --xml $xml)
  if ($LASTEXITCODE -ne 0) { throw "Cannot read $Table. Check the environment, permissions and virtual tables." }
  $titles = @($output | Where-Object { $_ -match '^\s*mserp_' })
  $rows = @($output | Where-Object { $_ -match '[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}\s*$' -and $_ -notmatch '^Connected' })
  if ($titles.Count -ne 1 -or $rows.Count -ne 1) { throw "Expected one $Table row. Review missing or split records manually." }
  $names = $titles[0].Trim() -split '\s+'
  $values = $rows[0].Trim() -split '\s+'
  if ($names.Count -ne $values.Count -or $names[-1] -ne "mserp_${Table}id") { throw "Incomplete or unexpected $Table row." }
  $result = @{}
  foreach ($field in $Fields) {
    $index = [array]::IndexOf($names, "mserp_$field")
    if ($index -lt 0) { throw "Missing $field." }
    $result[$field] = $values[$index]
  }
  return $result
}
function Convert-LineNumber([string]$Value, [int]$Scale = 1) {
  if ($Value -notmatch '^[0-9]+(\.[0-9]+)?$') { throw 'Expected a positive decimal without grouping.' }
  $number = [decimal]::Parse($Value, [cultureinfo]::InvariantCulture) * $Scale
  if ($number -le 0 -or $number -gt 10000000 -or $number -ne [math]::Truncate($number)) { throw 'Unsupported quantity or precision.' }
  return [int]$number
}
$header = Read-DemoLine 'purchpurchaseorderheaderv2entity' @('currencycode') @{purchaseordernumber=$PurchaseOrder}
$order = Read-DemoLine 'purchpurchaseorderlinev2entity' @('orderedpurchasequantity','purchaseprice','purchasepricequantity','purchaseunitsymbol') @{purchaseordernumber=$PurchaseOrder;inventorylotid=$Lot}
$line = Read-DemoLine 'vendinvoiceinfolinebientity' @('purchunit','receivenow','purchprice') @{origpurchid=$PurchaseOrder;inventtransid=$Lot}
$receipt = Read-DemoLine 'vendpackingsliptransbientity' @('qty','purchunit') @{origpurchid=$PurchaseOrder;inventtransid=$Lot}
$posted = Read-DemoLine 'vendinvoicetransbientity' @('qty') @{inventtransid=$Lot}
if ($header.currencycode -ne 'USD' -or $line.purchunit -ne 'ea' -or $receipt.purchunit -ne 'ea' -or $order.purchaseunitsymbol -ne 'ea' -or (Convert-LineNumber $order.purchasepricequantity) -ne 1) {
  throw 'This example assumes USD per each. Check currency and units manually.'
}
[ordered]@{
  source='Demo snapshot - prior posting on same inventory transaction'
  currency='USD'
  ordered=Convert-LineNumber $order.orderedpurchasequantity
  received=Convert-LineNumber $receipt.qty
  billed=Convert-LineNumber $line.receivenow
  poCents=Convert-LineNumber $order.purchaseprice 100
  invoiceCents=Convert-LineNumber $line.purchprice 100
  posted=Convert-LineNumber $posted.qty
} | ConvertTo-Json -Compress
