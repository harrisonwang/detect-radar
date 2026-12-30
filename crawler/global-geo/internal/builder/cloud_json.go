package builder

import (
	"encoding/json"
	"strings"
)

type cloudRegionGeo struct {
	Country    string
	RegionCode string
	Region     string
	City       string
}

var awsRegionGeo = map[string]cloudRegionGeo{
	"us-east-1":      {Country: "US", RegionCode: "US-VA", Region: "Virginia", City: "Ashburn"},
	"us-east-2":      {Country: "US", RegionCode: "US-OH", Region: "Ohio", City: "Columbus"},
	"us-west-1":      {Country: "US", RegionCode: "US-CA", Region: "California", City: "San Jose"},
	"us-west-2":      {Country: "US", RegionCode: "US-OR", Region: "Oregon", City: "Boardman"},
	"us-gov-east-1":  {Country: "US", RegionCode: "US-OH", Region: "Ohio", City: "Columbus"},
	"us-gov-west-1":  {Country: "US", RegionCode: "US-OR", Region: "Oregon", City: "Boardman"},
	"ca-central-1":   {Country: "CA", RegionCode: "CA-QC", Region: "Quebec", City: "Montreal"},
	"ca-west-1":      {Country: "CA", RegionCode: "CA-AB", Region: "Alberta", City: "Calgary"},
	"mx-central-1":   {Country: "MX", RegionCode: "MX-QUE", Region: "Queretaro", City: "Queretaro"},
	"sa-east-1":      {Country: "BR", RegionCode: "BR-SP", Region: "Sao Paulo", City: "Sao Paulo"},
	"eu-west-1":      {Country: "IE", RegionCode: "IE-D", Region: "Dublin", City: "Dublin"},
	"eu-west-2":      {Country: "GB", RegionCode: "GB-LND", Region: "England", City: "London"},
	"eu-west-3":      {Country: "FR", RegionCode: "FR-IDF", Region: "Ile-de-France", City: "Paris"},
	"eu-central-1":   {Country: "DE", RegionCode: "DE-HE", Region: "Hesse", City: "Frankfurt"},
	"eu-central-2":   {Country: "CH", RegionCode: "CH-ZH", Region: "Zurich", City: "Zurich"},
	"eu-north-1":     {Country: "SE", RegionCode: "SE-AB", Region: "Stockholm", City: "Stockholm"},
	"eu-south-1":     {Country: "IT", RegionCode: "IT-MI", Region: "Lombardy", City: "Milan"},
	"eu-south-2":     {Country: "ES", RegionCode: "ES-AR", Region: "Aragon", City: "Zaragoza"},
	"il-central-1":   {Country: "IL", RegionCode: "IL-TA", Region: "Tel Aviv", City: "Tel Aviv"},
	"me-south-1":     {Country: "BH", Region: "Manama", City: "Manama"},
	"me-central-1":   {Country: "AE", RegionCode: "AE-DU", Region: "Dubai", City: "Dubai"},
	"af-south-1":     {Country: "ZA", Region: "Western Cape", City: "Cape Town"},
	"ap-east-1":      {Country: "HK", Region: "Hong Kong", City: "Hong Kong"},
	"ap-east-2":      {Country: "TW", Region: "Taipei", City: "Taipei"},
	"ap-northeast-1": {Country: "JP", RegionCode: "JP-13", Region: "Tokyo", City: "Tokyo"},
	"ap-northeast-2": {Country: "KR", RegionCode: "KR-11", Region: "Seoul", City: "Seoul"},
	"ap-northeast-3": {Country: "JP", RegionCode: "JP-27", Region: "Osaka", City: "Osaka"},
	"ap-southeast-1": {Country: "SG", Region: "Singapore", City: "Singapore"},
	"ap-southeast-2": {Country: "AU", RegionCode: "AU-NSW", Region: "New South Wales", City: "Sydney"},
	"ap-southeast-3": {Country: "ID", Region: "Jakarta", City: "Jakarta"},
	"ap-southeast-4": {Country: "AU", RegionCode: "AU-VIC", Region: "Victoria", City: "Melbourne"},
	"ap-southeast-5": {Country: "MY", Region: "Kuala Lumpur", City: "Kuala Lumpur"},
	"ap-southeast-7": {Country: "TH", Region: "Bangkok", City: "Bangkok"},
	"ap-south-1":     {Country: "IN", RegionCode: "IN-MH", Region: "Maharashtra", City: "Mumbai"},
	"ap-south-2":     {Country: "IN", RegionCode: "IN-TG", Region: "Telangana", City: "Hyderabad"},
}

var oracleRegionGeo = map[string]cloudRegionGeo{
	"us-ashburn-1":      {Country: "US", RegionCode: "US-VA", Region: "Virginia", City: "Ashburn"},
	"us-phoenix-1":      {Country: "US", RegionCode: "US-AZ", Region: "Arizona", City: "Phoenix"},
	"us-sanjose-1":      {Country: "US", RegionCode: "US-CA", Region: "California", City: "San Jose"},
	"us-chicago-1":      {Country: "US", RegionCode: "US-IL", Region: "Illinois", City: "Chicago"},
	"ca-toronto-1":      {Country: "CA", RegionCode: "CA-ON", Region: "Ontario", City: "Toronto"},
	"ca-montreal-1":     {Country: "CA", RegionCode: "CA-QC", Region: "Quebec", City: "Montreal"},
	"mx-queretaro-1":    {Country: "MX", RegionCode: "MX-QUE", Region: "Queretaro", City: "Queretaro"},
	"mx-monterrey-1":    {Country: "MX", Region: "Nuevo Leon", City: "Monterrey"},
	"sa-saopaulo-1":     {Country: "BR", RegionCode: "BR-SP", Region: "Sao Paulo", City: "Sao Paulo"},
	"sa-vinhedo-1":      {Country: "BR", RegionCode: "BR-SP", Region: "Sao Paulo", City: "Vinhedo"},
	"sa-santiago-1":     {Country: "CL", RegionCode: "CL-RM", Region: "Santiago", City: "Santiago"},
	"sa-valparaiso-1":   {Country: "CL", Region: "Valparaiso", City: "Valparaiso"},
	"sa-bogota-1":       {Country: "CO", Region: "Bogota", City: "Bogota"},
	"uk-london-1":       {Country: "GB", RegionCode: "GB-LND", Region: "England", City: "London"},
	"uk-cardiff-1":      {Country: "GB", Region: "Wales", City: "Newport"},
	"eu-frankfurt-1":    {Country: "DE", RegionCode: "DE-HE", Region: "Hesse", City: "Frankfurt"},
	"eu-amsterdam-1":    {Country: "NL", RegionCode: "NL-NH", Region: "North Holland", City: "Amsterdam"},
	"eu-zurich-1":       {Country: "CH", RegionCode: "CH-ZH", Region: "Zurich", City: "Zurich"},
	"eu-paris-1":        {Country: "FR", RegionCode: "FR-IDF", Region: "Ile-de-France", City: "Paris"},
	"eu-marseille-1":    {Country: "FR", Region: "Provence-Alpes-Cote d'Azur", City: "Marseille"},
	"eu-milan-1":        {Country: "IT", RegionCode: "IT-MI", Region: "Lombardy", City: "Milan"},
	"eu-madrid-1":       {Country: "ES", RegionCode: "ES-MD", Region: "Madrid", City: "Madrid"},
	"eu-stockholm-1":    {Country: "SE", RegionCode: "SE-AB", Region: "Stockholm", City: "Stockholm"},
	"il-jerusalem-1":    {Country: "IL", Region: "Jerusalem", City: "Jerusalem"},
	"me-dubai-1":        {Country: "AE", RegionCode: "AE-DU", Region: "Dubai", City: "Dubai"},
	"me-abudhabi-1":     {Country: "AE", Region: "Abu Dhabi", City: "Abu Dhabi"},
	"me-jeddah-1":       {Country: "SA", Region: "Makkah", City: "Jeddah"},
	"me-riyadh-1":       {Country: "SA", Region: "Riyadh", City: "Riyadh"},
	"af-johannesburg-1": {Country: "ZA", RegionCode: "ZA-GP", Region: "Gauteng", City: "Johannesburg"},
	"ap-tokyo-1":        {Country: "JP", RegionCode: "JP-13", Region: "Tokyo", City: "Tokyo"},
	"ap-osaka-1":        {Country: "JP", RegionCode: "JP-27", Region: "Osaka", City: "Osaka"},
	"ap-seoul-1":        {Country: "KR", RegionCode: "KR-11", Region: "Seoul", City: "Seoul"},
	"ap-chuncheon-1":    {Country: "KR", Region: "Gangwon", City: "Chuncheon"},
	"ap-singapore-1":    {Country: "SG", Region: "Singapore", City: "Singapore"},
	"ap-singapore-2":    {Country: "SG", Region: "Singapore", City: "Singapore"},
	"ap-sydney-1":       {Country: "AU", RegionCode: "AU-NSW", Region: "New South Wales", City: "Sydney"},
	"ap-melbourne-1":    {Country: "AU", RegionCode: "AU-VIC", Region: "Victoria", City: "Melbourne"},
	"ap-mumbai-1":       {Country: "IN", RegionCode: "IN-MH", Region: "Maharashtra", City: "Mumbai"},
	"ap-hyderabad-1":    {Country: "IN", RegionCode: "IN-TG", Region: "Telangana", City: "Hyderabad"},
}

var gcpRegionGeo = map[string]cloudRegionGeo{
	"us-east1":                {Country: "US", Region: "South Carolina", City: "Moncks Corner"},
	"us-east4":                {Country: "US", RegionCode: "US-VA", Region: "Virginia", City: "Ashburn"},
	"us-east5":                {Country: "US", RegionCode: "US-OH", Region: "Ohio", City: "Columbus"},
	"us-central1":             {Country: "US", Region: "Iowa", City: "Council Bluffs"},
	"us-south1":               {Country: "US", RegionCode: "US-TX", Region: "Texas", City: "Dallas"},
	"us-west1":                {Country: "US", RegionCode: "US-OR", Region: "Oregon", City: "The Dalles"},
	"us-west2":                {Country: "US", RegionCode: "US-CA", Region: "California", City: "Los Angeles"},
	"us-west3":                {Country: "US", RegionCode: "US-UT", Region: "Utah", City: "Salt Lake City"},
	"us-west4":                {Country: "US", RegionCode: "US-NV", Region: "Nevada", City: "Las Vegas"},
	"northamerica-northeast1": {Country: "CA", RegionCode: "CA-QC", Region: "Quebec", City: "Montreal"},
	"northamerica-northeast2": {Country: "CA", RegionCode: "CA-ON", Region: "Ontario", City: "Toronto"},
	"northamerica-south1":     {Country: "MX", RegionCode: "MX-QUE", Region: "Queretaro", City: "Queretaro"},
	"southamerica-east1":      {Country: "BR", RegionCode: "BR-SP", Region: "Sao Paulo", City: "Osasco"},
	"southamerica-west1":      {Country: "CL", RegionCode: "CL-RM", Region: "Santiago", City: "Santiago"},
	"europe-west1":            {Country: "BE", Region: "Hainaut", City: "St. Ghislain"},
	"europe-west2":            {Country: "GB", RegionCode: "GB-LND", Region: "England", City: "London"},
	"europe-west3":            {Country: "DE", RegionCode: "DE-HE", Region: "Hesse", City: "Frankfurt"},
	"europe-west4":            {Country: "NL", Region: "Groningen", City: "Eemshaven"},
	"europe-west6":            {Country: "CH", RegionCode: "CH-ZH", Region: "Zurich", City: "Zurich"},
	"europe-west8":            {Country: "IT", RegionCode: "IT-MI", Region: "Lombardy", City: "Milan"},
	"europe-west9":            {Country: "FR", RegionCode: "FR-IDF", Region: "Ile-de-France", City: "Paris"},
	"europe-west10":           {Country: "DE", RegionCode: "DE-BE", Region: "Berlin", City: "Berlin"},
	"europe-west12":           {Country: "IT", Region: "Piedmont", City: "Turin"},
	"europe-north1":           {Country: "FI", Region: "Kymenlaakso", City: "Hamina"},
	"europe-north2":           {Country: "SE", RegionCode: "SE-AB", Region: "Stockholm", City: "Stockholm"},
	"europe-central2":         {Country: "PL", RegionCode: "PL-14", Region: "Masovia", City: "Warsaw"},
	"europe-southwest1":       {Country: "ES", RegionCode: "ES-MD", Region: "Madrid", City: "Madrid"},
	"me-west1":                {Country: "IL", RegionCode: "IL-TA", Region: "Tel Aviv", City: "Tel Aviv"},
	"me-central1":             {Country: "QA", Region: "Doha", City: "Doha"},
	"me-central2":             {Country: "SA", Region: "Eastern Province", City: "Dammam"},
	"africa-south1":           {Country: "ZA", RegionCode: "ZA-GP", Region: "Gauteng", City: "Johannesburg"},
	"asia-east1":              {Country: "TW", Region: "Changhua", City: "Changhua"},
	"asia-east2":              {Country: "HK", Region: "Hong Kong", City: "Hong Kong"},
	"asia-northeast1":         {Country: "JP", RegionCode: "JP-13", Region: "Tokyo", City: "Tokyo"},
	"asia-northeast2":         {Country: "JP", RegionCode: "JP-27", Region: "Osaka", City: "Osaka"},
	"asia-northeast3":         {Country: "KR", RegionCode: "KR-11", Region: "Seoul", City: "Seoul"},
	"asia-southeast1":         {Country: "SG", Region: "Singapore", City: "Singapore"},
	"asia-southeast2":         {Country: "ID", Region: "Jakarta", City: "Jakarta"},
	"asia-south1":             {Country: "IN", RegionCode: "IN-MH", Region: "Maharashtra", City: "Mumbai"},
	"asia-south2":             {Country: "IN", RegionCode: "IN-DL", Region: "Delhi", City: "Delhi"},
	"australia-southeast1":    {Country: "AU", RegionCode: "AU-NSW", Region: "New South Wales", City: "Sydney"},
	"australia-southeast2":    {Country: "AU", RegionCode: "AU-VIC", Region: "Victoria", City: "Melbourne"},
}

const (
	AWSIPRangesURL    = "https://ip-ranges.amazonaws.com/ip-ranges.json"
	OracleIPRangesURL = "https://docs.oracle.com/en-us/iaas/tools/public_ip_ranges.json"
	GCPIPRangesURL    = "https://www.gstatic.com/ipranges/cloud.json"
)

func ParseAWSIPRanges(data []byte, priority int) ([]FeedEntry, error) {
	var payload struct {
		Prefixes []struct {
			IPPrefix string `json:"ip_prefix"`
			Region   string `json:"region"`
			Service  string `json:"service"`
		} `json:"prefixes"`
		IPv6Prefixes []struct {
			IPv6Prefix string `json:"ipv6_prefix"`
			Region     string `json:"region"`
			Service    string `json:"service"`
		} `json:"ipv6_prefixes"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return nil, err
	}

	var entries []FeedEntry
	appendOne := func(rawCIDR, region, service string) {
		if strings.EqualFold(region, "GLOBAL") || strings.EqualFold(service, "CLOUDFRONT") {
			return
		}
		geo, ok := awsRegionGeo[strings.ToLower(strings.TrimSpace(region))]
		if !ok {
			return
		}
		pfx, ok := parseGeofeedPrefix(rawCIDR)
		if !ok {
			return
		}
		entries = append(entries, FeedEntry{
			Prefix:     pfx,
			Country:    geo.Country,
			RegionCode: geo.RegionCode,
			Region:     geo.Region,
			City:       geo.City,
			Source:     "aws",
			Priority:   priority,
		})
	}
	for _, p := range payload.Prefixes {
		appendOne(p.IPPrefix, p.Region, p.Service)
	}
	for _, p := range payload.IPv6Prefixes {
		appendOne(p.IPv6Prefix, p.Region, p.Service)
	}
	return entries, nil
}

func ParseOracleIPRanges(data []byte, priority int) ([]FeedEntry, error) {
	var payload struct {
		Regions []struct {
			Region string `json:"region"`
			CIDRs  []struct {
				CIDR string `json:"cidr"`
			} `json:"cidrs"`
		} `json:"regions"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return nil, err
	}

	var entries []FeedEntry
	for _, r := range payload.Regions {
		geo, ok := oracleRegionGeo[strings.ToLower(strings.TrimSpace(r.Region))]
		if !ok {
			continue
		}
		for _, c := range r.CIDRs {
			pfx, ok := parseGeofeedPrefix(c.CIDR)
			if !ok {
				continue
			}
			entries = append(entries, FeedEntry{
				Prefix:     pfx,
				Country:    geo.Country,
				RegionCode: geo.RegionCode,
				Region:     geo.Region,
				City:       geo.City,
				Source:     "oracle",
				Priority:   priority,
			})
		}
	}
	return entries, nil
}

func ParseGCPIPRanges(data []byte, priority int) ([]FeedEntry, error) {
	var payload struct {
		Prefixes []struct {
			IPv4Prefix string `json:"ipv4Prefix"`
			IPv6Prefix string `json:"ipv6Prefix"`
			Scope      string `json:"scope"`
		} `json:"prefixes"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		return nil, err
	}

	var entries []FeedEntry
	for _, p := range payload.Prefixes {
		geo, ok := gcpRegionGeo[strings.ToLower(strings.TrimSpace(p.Scope))]
		if !ok {
			continue
		}
		rawCIDR := p.IPv4Prefix
		if rawCIDR == "" {
			rawCIDR = p.IPv6Prefix
		}
		pfx, ok := parseGeofeedPrefix(rawCIDR)
		if !ok {
			continue
		}
		entries = append(entries, FeedEntry{
			Prefix:     pfx,
			Country:    geo.Country,
			RegionCode: geo.RegionCode,
			Region:     geo.Region,
			City:       geo.City,
			Source:     "gcp",
			Priority:   priority,
		})
	}
	return entries, nil
}
