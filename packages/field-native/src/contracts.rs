#![allow(clippy::redundant_closure_call)]
#![allow(clippy::needless_lifetimes)]
#![allow(clippy::match_single_binding)]
#![allow(clippy::clone_on_copy)]

#[doc = r" Error types."]
pub mod error {
    #[doc = r" Error from a `TryFrom` or `FromStr` implementation."]
    pub struct ConversionError(::std::borrow::Cow<'static, str>);
    impl ::std::error::Error for ConversionError {}
    impl ::std::fmt::Display for ConversionError {
        fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> Result<(), ::std::fmt::Error> {
            ::std::fmt::Display::fmt(&self.0, f)
        }
    }
    impl ::std::fmt::Debug for ConversionError {
        fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> Result<(), ::std::fmt::Error> {
            ::std::fmt::Debug::fmt(&self.0, f)
        }
    }
    impl From<&'static str> for ConversionError {
        fn from(value: &'static str) -> Self {
            Self(value.into())
        }
    }
    impl From<String> for ConversionError {
        fn from(value: String) -> Self {
            Self(value.into())
        }
    }
}
#[doc = "`Blake3Hex`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"pattern\": \"^[0-9a-f]{64}$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct Blake3Hex(::std::string::String);
impl ::std::ops::Deref for Blake3Hex {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<Blake3Hex> for ::std::string::String {
    fn from(value: Blake3Hex) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for Blake3Hex {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| ::regress::Regex::new("^[0-9a-f]{64}$").unwrap());
        if PATTERN.find(value).is_none() {
            return Err("doesn't match pattern \"^[0-9a-f]{64}$\"".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for Blake3Hex {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for Blake3Hex {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for Blake3Hex {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for Blake3Hex {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`CellEndpointSet`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"controlUrl\","]
#[doc = "    \"framesUrl\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"controlUrl\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"pattern\": \"^wss?:\\\\/\\\\/(127\\\\.0\\\\.0\\\\.1|\\\\[::1\\\\]|localhost)(:\\\\d{1,5})?(\\\\/[^?#]*)?$\""]
#[doc = "    },"]
#[doc = "    \"framesUrl\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"pattern\": \"^wss?:\\\\/\\\\/(127\\\\.0\\\\.0\\\\.1|\\\\[::1\\\\]|localhost)(:\\\\d{1,5})?(\\\\/[^?#]*)?$\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct CellEndpointSet {
    #[serde(rename = "controlUrl")]
    pub control_url: CellEndpointSetControlUrl,
    #[serde(rename = "framesUrl")]
    pub frames_url: CellEndpointSetFramesUrl,
}
impl CellEndpointSet {
    pub fn builder() -> builder::CellEndpointSet {
        Default::default()
    }
}
#[doc = "`CellEndpointSetControlUrl`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"pattern\": \"^wss?:\\\\/\\\\/(127\\\\.0\\\\.0\\\\.1|\\\\[::1\\\\]|localhost)(:\\\\d{1,5})?(\\\\/[^?#]*)?$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct CellEndpointSetControlUrl(::std::string::String);
impl ::std::ops::Deref for CellEndpointSetControlUrl {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<CellEndpointSetControlUrl> for ::std::string::String {
    fn from(value: CellEndpointSetControlUrl) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for CellEndpointSetControlUrl {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| {
                ::regress::Regex::new(
                    "^wss?:\\/\\/(127\\.0\\.0\\.1|\\[::1\\]|localhost)(:\\d{1,5})?(\\/[^?#]*)?$",
                )
                .unwrap()
            });
        if PATTERN.find(value).is_none() {
            return Err ("doesn't match pattern \"^wss?:\\/\\/(127\\.0\\.0\\.1|\\[::1\\]|localhost)(:\\d{1,5})?(\\/[^?#]*)?$\"" . into ()) ;
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for CellEndpointSetControlUrl {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for CellEndpointSetControlUrl {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for CellEndpointSetControlUrl {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for CellEndpointSetControlUrl {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`CellEndpointSetFramesUrl`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"pattern\": \"^wss?:\\\\/\\\\/(127\\\\.0\\\\.0\\\\.1|\\\\[::1\\\\]|localhost)(:\\\\d{1,5})?(\\\\/[^?#]*)?$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct CellEndpointSetFramesUrl(::std::string::String);
impl ::std::ops::Deref for CellEndpointSetFramesUrl {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<CellEndpointSetFramesUrl> for ::std::string::String {
    fn from(value: CellEndpointSetFramesUrl) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for CellEndpointSetFramesUrl {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| {
                ::regress::Regex::new(
                    "^wss?:\\/\\/(127\\.0\\.0\\.1|\\[::1\\]|localhost)(:\\d{1,5})?(\\/[^?#]*)?$",
                )
                .unwrap()
            });
        if PATTERN.find(value).is_none() {
            return Err ("doesn't match pattern \"^wss?:\\/\\/(127\\.0\\.0\\.1|\\[::1\\]|localhost)(:\\d{1,5})?(\\/[^?#]*)?$\"" . into ()) ;
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for CellEndpointSetFramesUrl {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for CellEndpointSetFramesUrl {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for CellEndpointSetFramesUrl {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for CellEndpointSetFramesUrl {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`ClientKind`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"shell-main\","]
#[doc = "    \"renderer\","]
#[doc = "    \"plugin-worker\","]
#[doc = "    \"ios\","]
#[doc = "    \"peer-fieldd\","]
#[doc = "    \"mcp-agent\","]
#[doc = "    \"fieldd\","]
#[doc = "    \"field-native\","]
#[doc = "    \"debug\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum ClientKind {
    #[serde(rename = "shell-main")]
    ShellMain,
    #[serde(rename = "renderer")]
    Renderer,
    #[serde(rename = "plugin-worker")]
    PluginWorker,
    #[serde(rename = "ios")]
    Ios,
    #[serde(rename = "peer-fieldd")]
    PeerFieldd,
    #[serde(rename = "mcp-agent")]
    McpAgent,
    #[serde(rename = "fieldd")]
    Fieldd,
    #[serde(rename = "field-native")]
    FieldNative,
    #[serde(rename = "debug")]
    Debug,
}
impl ::std::fmt::Display for ClientKind {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::ShellMain => f.write_str("shell-main"),
            Self::Renderer => f.write_str("renderer"),
            Self::PluginWorker => f.write_str("plugin-worker"),
            Self::Ios => f.write_str("ios"),
            Self::PeerFieldd => f.write_str("peer-fieldd"),
            Self::McpAgent => f.write_str("mcp-agent"),
            Self::Fieldd => f.write_str("fieldd"),
            Self::FieldNative => f.write_str("field-native"),
            Self::Debug => f.write_str("debug"),
        }
    }
}
impl ::std::str::FromStr for ClientKind {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "shell-main" => Ok(Self::ShellMain),
            "renderer" => Ok(Self::Renderer),
            "plugin-worker" => Ok(Self::PluginWorker),
            "ios" => Ok(Self::Ios),
            "peer-fieldd" => Ok(Self::PeerFieldd),
            "mcp-agent" => Ok(Self::McpAgent),
            "fieldd" => Ok(Self::Fieldd),
            "field-native" => Ok(Self::FieldNative),
            "debug" => Ok(Self::Debug),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for ClientKind {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for ClientKind {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for ClientKind {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`CustodySecret`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"pattern\": \"^[0-9a-f]{64}$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct CustodySecret(::std::string::String);
impl ::std::ops::Deref for CustodySecret {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<CustodySecret> for ::std::string::String {
    fn from(value: CustodySecret) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for CustodySecret {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| ::regress::Regex::new("^[0-9a-f]{64}$").unwrap());
        if PATTERN.find(value).is_none() {
            return Err("doesn't match pattern \"^[0-9a-f]{64}$\"".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for CustodySecret {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for CustodySecret {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for CustodySecret {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for CustodySecret {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`DesiredState`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"generation\","]
#[doc = "    \"terminals\","]
#[doc = "    \"workers\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"generation\": {"]
#[doc = "      \"type\": \"integer\""]
#[doc = "    },"]
#[doc = "    \"meshConfig\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshConfig\""]
#[doc = "    },"]
#[doc = "    \"observedBootId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"terminals\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/DesiredTerminal\""]
#[doc = "      }"]
#[doc = "    },"]
#[doc = "    \"workers\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/DesiredWorker\""]
#[doc = "      }"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct DesiredState {
    pub generation: i64,
    #[serde(
        rename = "meshConfig",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub mesh_config: ::std::option::Option<MeshConfig>,
    #[serde(
        rename = "observedBootId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub observed_boot_id: ::std::option::Option<::std::string::String>,
    pub terminals: ::std::vec::Vec<DesiredTerminal>,
    pub workers: ::std::vec::Vec<DesiredWorker>,
}
impl DesiredState {
    pub fn builder() -> builder::DesiredState {
        Default::default()
    }
}
#[doc = "`DesiredTerminal`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"sessionId\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"persistence\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"sessionId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct DesiredTerminal {
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub persistence: ::std::option::Option<::std::string::String>,
    #[serde(rename = "sessionId")]
    pub session_id: ::std::string::String,
}
impl DesiredTerminal {
    pub fn builder() -> builder::DesiredTerminal {
        Default::default()
    }
}
#[doc = "`DesiredWorker`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"id\","]
#[doc = "    \"kind\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"config\": {},"]
#[doc = "    \"id\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"kind\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct DesiredWorker {
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub config: ::std::option::Option<::serde_json::Value>,
    pub id: ::std::string::String,
    pub kind: ::std::string::String,
}
impl DesiredWorker {
    pub fn builder() -> builder::DesiredWorker {
        Default::default()
    }
}
#[doc = "`DiagnosticCursorV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 16384,"]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct DiagnosticCursorV1(::std::string::String);
impl ::std::ops::Deref for DiagnosticCursorV1 {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<DiagnosticCursorV1> for ::std::string::String {
    fn from(value: DiagnosticCursorV1) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for DiagnosticCursorV1 {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 16384usize {
            return Err("longer than 16384 characters".into());
        }
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for DiagnosticCursorV1 {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for DiagnosticCursorV1 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for DiagnosticCursorV1 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for DiagnosticCursorV1 {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "vibefield.diagnostics.delta.contract.v1"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"description\": \"vibefield.diagnostics.delta.contract.v1\","]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"cursor\","]
#[doc = "    \"droppedSincePrevious\","]
#[doc = "    \"records\","]
#[doc = "    \"v\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"cursor\": {"]
#[doc = "      \"$ref\": \"#/definitions/DiagnosticCursorV1\""]
#[doc = "    },"]
#[doc = "    \"droppedSincePrevious\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"records\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/LogRecordV1\""]
#[doc = "      },"]
#[doc = "      \"maxItems\": 2000"]
#[doc = "    },"]
#[doc = "    \"transportTruncatedRecords\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"v\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSchemaVersionV1\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct DiagnosticLogDeltaV1 {
    pub cursor: DiagnosticCursorV1,
    #[serde(rename = "droppedSincePrevious")]
    pub dropped_since_previous: LogSafeIntegerV1,
    pub records: ::std::vec::Vec<LogRecordV1>,
    #[serde(
        rename = "transportTruncatedRecords",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub transport_truncated_records: ::std::option::Option<LogSafeIntegerV1>,
    pub v: LogSchemaVersionV1,
}
impl DiagnosticLogDeltaV1 {
    pub fn builder() -> builder::DiagnosticLogDeltaV1 {
        Default::default()
    }
}
#[doc = "vibefield.diagnostics.contract.v1"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"description\": \"vibefield.diagnostics.contract.v1\","]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"droppedBefore\","]
#[doc = "    \"nextCursor\","]
#[doc = "    \"producers\","]
#[doc = "    \"records\","]
#[doc = "    \"v\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"droppedBefore\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"history\": {"]
#[doc = "      \"type\": \"object\","]
#[doc = "      \"required\": ["]
#[doc = "        \"parseFailures\","]
#[doc = "        \"scannedBytes\","]
#[doc = "        \"scannedSegments\","]
#[doc = "        \"skippedUnsafeSegments\","]
#[doc = "        \"truncated\""]
#[doc = "      ],"]
#[doc = "      \"properties\": {"]
#[doc = "        \"parseFailures\": {"]
#[doc = "          \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "        },"]
#[doc = "        \"scannedBytes\": {"]
#[doc = "          \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "        },"]
#[doc = "        \"scannedSegments\": {"]
#[doc = "          \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "        },"]
#[doc = "        \"skippedUnsafeSegments\": {"]
#[doc = "          \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "        },"]
#[doc = "        \"truncated\": {"]
#[doc = "          \"type\": \"boolean\""]
#[doc = "        }"]
#[doc = "      },"]
#[doc = "      \"additionalProperties\": true"]
#[doc = "    },"]
#[doc = "    \"nextCursor\": {"]
#[doc = "      \"$ref\": \"#/definitions/DiagnosticCursorV1\""]
#[doc = "    },"]
#[doc = "    \"producers\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/DiagnosticProducerStateV1\""]
#[doc = "      },"]
#[doc = "      \"maxItems\": 16"]
#[doc = "    },"]
#[doc = "    \"records\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/LogRecordV1\""]
#[doc = "      },"]
#[doc = "      \"maxItems\": 2000"]
#[doc = "    },"]
#[doc = "    \"transportTruncatedRecords\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"v\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSchemaVersionV1\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct DiagnosticLogSnapshotV1 {
    #[serde(rename = "droppedBefore")]
    pub dropped_before: LogSafeIntegerV1,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub history: ::std::option::Option<DiagnosticLogSnapshotV1History>,
    #[serde(rename = "nextCursor")]
    pub next_cursor: DiagnosticCursorV1,
    pub producers: ::std::vec::Vec<DiagnosticProducerStateV1>,
    pub records: ::std::vec::Vec<LogRecordV1>,
    #[serde(
        rename = "transportTruncatedRecords",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub transport_truncated_records: ::std::option::Option<LogSafeIntegerV1>,
    pub v: LogSchemaVersionV1,
}
impl DiagnosticLogSnapshotV1 {
    pub fn builder() -> builder::DiagnosticLogSnapshotV1 {
        Default::default()
    }
}
#[doc = "`DiagnosticLogSnapshotV1History`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"parseFailures\","]
#[doc = "    \"scannedBytes\","]
#[doc = "    \"scannedSegments\","]
#[doc = "    \"skippedUnsafeSegments\","]
#[doc = "    \"truncated\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"parseFailures\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"scannedBytes\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"scannedSegments\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"skippedUnsafeSegments\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"truncated\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct DiagnosticLogSnapshotV1History {
    #[serde(rename = "parseFailures")]
    pub parse_failures: LogSafeIntegerV1,
    #[serde(rename = "scannedBytes")]
    pub scanned_bytes: LogSafeIntegerV1,
    #[serde(rename = "scannedSegments")]
    pub scanned_segments: LogSafeIntegerV1,
    #[serde(rename = "skippedUnsafeSegments")]
    pub skipped_unsafe_segments: LogSafeIntegerV1,
    pub truncated: bool,
}
impl DiagnosticLogSnapshotV1History {
    pub fn builder() -> builder::DiagnosticLogSnapshotV1History {
        Default::default()
    }
}
#[doc = "`DiagnosticProducerStateV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"bootId\","]
#[doc = "    \"droppedBefore\","]
#[doc = "    \"health\","]
#[doc = "    \"instanceId\","]
#[doc = "    \"newestCursor\","]
#[doc = "    \"oldestCursor\","]
#[doc = "    \"producerId\","]
#[doc = "    \"service\","]
#[doc = "    \"stream\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"bootId\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogBoundedIdentityV1\""]
#[doc = "    },"]
#[doc = "    \"droppedBefore\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"health\": {"]
#[doc = "      \"$ref\": \"#/definitions/LoggingHealthV1\""]
#[doc = "    },"]
#[doc = "    \"instanceId\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogBoundedIdentityV1\""]
#[doc = "    },"]
#[doc = "    \"newestCursor\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"oldestCursor\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"producerId\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogBoundedIdentityV1\""]
#[doc = "    },"]
#[doc = "    \"service\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogServiceV1\""]
#[doc = "    },"]
#[doc = "    \"stream\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogStreamV1\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct DiagnosticProducerStateV1 {
    #[serde(rename = "bootId")]
    pub boot_id: LogBoundedIdentityV1,
    #[serde(rename = "droppedBefore")]
    pub dropped_before: LogSafeIntegerV1,
    pub health: LoggingHealthV1,
    #[serde(rename = "instanceId")]
    pub instance_id: LogBoundedIdentityV1,
    #[serde(rename = "newestCursor")]
    pub newest_cursor: LogSafeIntegerV1,
    #[serde(rename = "oldestCursor")]
    pub oldest_cursor: LogSafeIntegerV1,
    #[serde(rename = "producerId")]
    pub producer_id: LogBoundedIdentityV1,
    pub service: LogServiceV1,
    pub stream: LogStreamV1,
}
impl DiagnosticProducerStateV1 {
    pub fn builder() -> builder::DiagnosticProducerStateV1 {
        Default::default()
    }
}
#[doc = "`ErrorData`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"kind\","]
#[doc = "    \"retryable\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"details\": {},"]
#[doc = "    \"kind\": {"]
#[doc = "      \"$ref\": \"#/definitions/ErrorKind\""]
#[doc = "    },"]
#[doc = "    \"retryable\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct ErrorData {
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub details: ::std::option::Option<::serde_json::Value>,
    pub kind: ErrorKind,
    pub retryable: bool,
}
impl ErrorData {
    pub fn builder() -> builder::ErrorData {
        Default::default()
    }
}
#[doc = "`ErrorKind`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"UNAUTHORIZED\","]
#[doc = "    \"FORBIDDEN_SCOPE\","]
#[doc = "    \"NOT_FOUND\","]
#[doc = "    \"CONFLICT\","]
#[doc = "    \"PRECONDITION_FAILED\","]
#[doc = "    \"UNAVAILABLE\","]
#[doc = "    \"AUDIT_UNAVAILABLE\","]
#[doc = "    \"TIMEOUT\","]
#[doc = "    \"INCOMPATIBLE\","]
#[doc = "    \"RESOURCE_EXHAUSTED\","]
#[doc = "    \"INTERNAL\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum ErrorKind {
    #[serde(rename = "UNAUTHORIZED")]
    Unauthorized,
    #[serde(rename = "FORBIDDEN_SCOPE")]
    ForbiddenScope,
    #[serde(rename = "NOT_FOUND")]
    NotFound,
    #[serde(rename = "CONFLICT")]
    Conflict,
    #[serde(rename = "PRECONDITION_FAILED")]
    PreconditionFailed,
    #[serde(rename = "UNAVAILABLE")]
    Unavailable,
    #[serde(rename = "AUDIT_UNAVAILABLE")]
    AuditUnavailable,
    #[serde(rename = "TIMEOUT")]
    Timeout,
    #[serde(rename = "INCOMPATIBLE")]
    Incompatible,
    #[serde(rename = "RESOURCE_EXHAUSTED")]
    ResourceExhausted,
    #[serde(rename = "INTERNAL")]
    Internal,
}
impl ::std::fmt::Display for ErrorKind {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Unauthorized => f.write_str("UNAUTHORIZED"),
            Self::ForbiddenScope => f.write_str("FORBIDDEN_SCOPE"),
            Self::NotFound => f.write_str("NOT_FOUND"),
            Self::Conflict => f.write_str("CONFLICT"),
            Self::PreconditionFailed => f.write_str("PRECONDITION_FAILED"),
            Self::Unavailable => f.write_str("UNAVAILABLE"),
            Self::AuditUnavailable => f.write_str("AUDIT_UNAVAILABLE"),
            Self::Timeout => f.write_str("TIMEOUT"),
            Self::Incompatible => f.write_str("INCOMPATIBLE"),
            Self::ResourceExhausted => f.write_str("RESOURCE_EXHAUSTED"),
            Self::Internal => f.write_str("INTERNAL"),
        }
    }
}
impl ::std::str::FromStr for ErrorKind {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "UNAUTHORIZED" => Ok(Self::Unauthorized),
            "FORBIDDEN_SCOPE" => Ok(Self::ForbiddenScope),
            "NOT_FOUND" => Ok(Self::NotFound),
            "CONFLICT" => Ok(Self::Conflict),
            "PRECONDITION_FAILED" => Ok(Self::PreconditionFailed),
            "UNAVAILABLE" => Ok(Self::Unavailable),
            "AUDIT_UNAVAILABLE" => Ok(Self::AuditUnavailable),
            "TIMEOUT" => Ok(Self::Timeout),
            "INCOMPATIBLE" => Ok(Self::Incompatible),
            "RESOURCE_EXHAUSTED" => Ok(Self::ResourceExhausted),
            "INTERNAL" => Ok(Self::Internal),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for ErrorKind {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for ErrorKind {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for ErrorKind {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`FileTransferId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"pattern\": \"^[0-9A-HJKMNP-TV-Z]{26}$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct FileTransferId(::std::string::String);
impl ::std::ops::Deref for FileTransferId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<FileTransferId> for ::std::string::String {
    fn from(value: FileTransferId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for FileTransferId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| {
                ::regress::Regex::new("^[0-9A-HJKMNP-TV-Z]{26}$").unwrap()
            });
        if PATTERN.find(value).is_none() {
            return Err("doesn't match pattern \"^[0-9A-HJKMNP-TV-Z]{26}$\"".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for FileTransferId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FileTransferId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FileTransferId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for FileTransferId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`FileTransferLanded`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"pattern\": \"^[0-9a-f]{64}\\\\.[0-9A-HJKMNP-TV-Z]{26}$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct FileTransferLanded(::std::string::String);
impl ::std::ops::Deref for FileTransferLanded {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<FileTransferLanded> for ::std::string::String {
    fn from(value: FileTransferLanded) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for FileTransferLanded {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| {
                ::regress::Regex::new("^[0-9a-f]{64}\\.[0-9A-HJKMNP-TV-Z]{26}$").unwrap()
            });
        if PATTERN.find(value).is_none() {
            return Err("doesn't match pattern \"^[0-9a-f]{64}\\.[0-9A-HJKMNP-TV-Z]{26}$\"".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for FileTransferLanded {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FileTransferLanded {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FileTransferLanded {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for FileTransferLanded {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`FileTransferPath`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 1024,"]
#[doc = "  \"pattern\": \"^[A-Za-z0-9_-][A-Za-z0-9._-]*(?:\\\\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct FileTransferPath(::std::string::String);
impl ::std::ops::Deref for FileTransferPath {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<FileTransferPath> for ::std::string::String {
    fn from(value: FileTransferPath) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for FileTransferPath {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 1024usize {
            return Err("longer than 1024 characters".into());
        }
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| {
                ::regress::Regex::new(
                    "^[A-Za-z0-9_-][A-Za-z0-9._-]*(?:\\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$",
                )
                .unwrap()
            });
        if PATTERN.find(value).is_none() {
            return Err ("doesn't match pattern \"^[A-Za-z0-9_-][A-Za-z0-9._-]*(?:\\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$\"" . into ()) ;
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for FileTransferPath {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FileTransferPath {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FileTransferPath {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for FileTransferPath {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`FileTransferRootName`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"drive-objects\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum FileTransferRootName {
    #[serde(rename = "drive-objects")]
    DriveObjects,
}
impl ::std::fmt::Display for FileTransferRootName {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::DriveObjects => f.write_str("drive-objects"),
        }
    }
}
impl ::std::str::FromStr for FileTransferRootName {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "drive-objects" => Ok(Self::DriveObjects),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for FileTransferRootName {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FileTransferRootName {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FileTransferRootName {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`FreewayAdmitRow`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"deviceId\","]
#[doc = "    \"role\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"deviceId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"role\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"enum\": ["]
#[doc = "        \"desktop\","]
#[doc = "        \"phone\""]
#[doc = "      ]"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct FreewayAdmitRow {
    #[serde(rename = "deviceId")]
    pub device_id: FreewayAdmitRowDeviceId,
    pub role: FreewayAdmitRowRole,
}
impl FreewayAdmitRow {
    pub fn builder() -> builder::FreewayAdmitRow {
        Default::default()
    }
}
#[doc = "`FreewayAdmitRowDeviceId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct FreewayAdmitRowDeviceId(::std::string::String);
impl ::std::ops::Deref for FreewayAdmitRowDeviceId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<FreewayAdmitRowDeviceId> for ::std::string::String {
    fn from(value: FreewayAdmitRowDeviceId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for FreewayAdmitRowDeviceId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for FreewayAdmitRowDeviceId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayAdmitRowDeviceId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayAdmitRowDeviceId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for FreewayAdmitRowDeviceId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`FreewayAdmitRowRole`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"desktop\","]
#[doc = "    \"phone\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum FreewayAdmitRowRole {
    #[serde(rename = "desktop")]
    Desktop,
    #[serde(rename = "phone")]
    Phone,
}
impl ::std::fmt::Display for FreewayAdmitRowRole {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Desktop => f.write_str("desktop"),
            Self::Phone => f.write_str("phone"),
        }
    }
}
impl ::std::str::FromStr for FreewayAdmitRowRole {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "desktop" => Ok(Self::Desktop),
            "phone" => Ok(Self::Phone),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for FreewayAdmitRowRole {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayAdmitRowRole {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayAdmitRowRole {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`FreewayDeclareParams`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"admit\","]
#[doc = "    \"deviceId\","]
#[doc = "    \"doors\","]
#[doc = "    \"exposure\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"admit\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/FreewayAdmitRow\""]
#[doc = "      }"]
#[doc = "    },"]
#[doc = "    \"deviceId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"doors\": {"]
#[doc = "      \"$ref\": \"#/definitions/FreewayDoors\""]
#[doc = "    },"]
#[doc = "    \"exposure\": {"]
#[doc = "      \"$ref\": \"#/definitions/FreewayExposure\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct FreewayDeclareParams {
    pub admit: ::std::vec::Vec<FreewayAdmitRow>,
    #[serde(rename = "deviceId")]
    pub device_id: FreewayDeclareParamsDeviceId,
    pub doors: FreewayDoors,
    pub exposure: FreewayExposure,
}
impl FreewayDeclareParams {
    pub fn builder() -> builder::FreewayDeclareParams {
        Default::default()
    }
}
#[doc = "`FreewayDeclareParamsDeviceId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct FreewayDeclareParamsDeviceId(::std::string::String);
impl ::std::ops::Deref for FreewayDeclareParamsDeviceId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<FreewayDeclareParamsDeviceId> for ::std::string::String {
    fn from(value: FreewayDeclareParamsDeviceId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for FreewayDeclareParamsDeviceId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for FreewayDeclareParamsDeviceId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayDeclareParamsDeviceId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayDeclareParamsDeviceId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for FreewayDeclareParamsDeviceId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`FreewayDeclareResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
#[serde(transparent)]
pub struct FreewayDeclareResult(pub ::serde_json::Map<::std::string::String, ::serde_json::Value>);
impl ::std::ops::Deref for FreewayDeclareResult {
    type Target = ::serde_json::Map<::std::string::String, ::serde_json::Value>;
    fn deref(&self) -> &::serde_json::Map<::std::string::String, ::serde_json::Value> {
        &self.0
    }
}
impl ::std::convert::From<FreewayDeclareResult>
    for ::serde_json::Map<::std::string::String, ::serde_json::Value>
{
    fn from(value: FreewayDeclareResult) -> Self {
        value.0
    }
}
impl ::std::convert::From<::serde_json::Map<::std::string::String, ::serde_json::Value>>
    for FreewayDeclareResult
{
    fn from(value: ::serde_json::Map<::std::string::String, ::serde_json::Value>) -> Self {
        Self(value)
    }
}
#[doc = "`FreewayDoors`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"properties\": {"]
#[doc = "    \"blob\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"files\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"index\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"product\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct FreewayDoors {
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub blob: ::std::option::Option<FreewayDoorsBlob>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub files: ::std::option::Option<FreewayDoorsFiles>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub index: ::std::option::Option<FreewayDoorsIndex>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub product: ::std::option::Option<FreewayDoorsProduct>,
}
impl ::std::default::Default for FreewayDoors {
    fn default() -> Self {
        Self {
            blob: Default::default(),
            files: Default::default(),
            index: Default::default(),
            product: Default::default(),
        }
    }
}
impl FreewayDoors {
    pub fn builder() -> builder::FreewayDoors {
        Default::default()
    }
}
#[doc = "`FreewayDoorsBlob`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct FreewayDoorsBlob(::std::string::String);
impl ::std::ops::Deref for FreewayDoorsBlob {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<FreewayDoorsBlob> for ::std::string::String {
    fn from(value: FreewayDoorsBlob) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for FreewayDoorsBlob {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for FreewayDoorsBlob {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayDoorsBlob {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayDoorsBlob {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for FreewayDoorsBlob {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`FreewayDoorsFiles`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct FreewayDoorsFiles(::std::string::String);
impl ::std::ops::Deref for FreewayDoorsFiles {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<FreewayDoorsFiles> for ::std::string::String {
    fn from(value: FreewayDoorsFiles) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for FreewayDoorsFiles {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for FreewayDoorsFiles {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayDoorsFiles {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayDoorsFiles {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for FreewayDoorsFiles {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`FreewayDoorsIndex`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct FreewayDoorsIndex(::std::string::String);
impl ::std::ops::Deref for FreewayDoorsIndex {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<FreewayDoorsIndex> for ::std::string::String {
    fn from(value: FreewayDoorsIndex) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for FreewayDoorsIndex {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for FreewayDoorsIndex {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayDoorsIndex {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayDoorsIndex {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for FreewayDoorsIndex {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`FreewayDoorsProduct`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct FreewayDoorsProduct(::std::string::String);
impl ::std::ops::Deref for FreewayDoorsProduct {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<FreewayDoorsProduct> for ::std::string::String {
    fn from(value: FreewayDoorsProduct) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for FreewayDoorsProduct {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for FreewayDoorsProduct {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayDoorsProduct {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayDoorsProduct {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for FreewayDoorsProduct {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`FreewayExposure`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"terminals\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"terminals\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct FreewayExposure {
    pub terminals: bool,
}
impl FreewayExposure {
    pub fn builder() -> builder::FreewayExposure {
        Default::default()
    }
}
#[doc = "`FreewayJoinRow`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"at\","]
#[doc = "    \"clientId\","]
#[doc = "    \"cursor\","]
#[doc = "    \"kind\","]
#[doc = "    \"rights\","]
#[doc = "    \"sessionId\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"at\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"clientId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"cursor\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 1.0"]
#[doc = "    },"]
#[doc = "    \"kind\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"enum\": ["]
#[doc = "        \"joined\","]
#[doc = "        \"left\""]
#[doc = "      ]"]
#[doc = "    },"]
#[doc = "    \"rights\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"type\": \"string\","]
#[doc = "        \"enum\": ["]
#[doc = "          \"geometry\","]
#[doc = "          \"geometryAdmin\","]
#[doc = "          \"input\","]
#[doc = "          \"read\""]
#[doc = "        ]"]
#[doc = "      }"]
#[doc = "    },"]
#[doc = "    \"sessionId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct FreewayJoinRow {
    pub at: u64,
    #[serde(rename = "clientId")]
    pub client_id: FreewayJoinRowClientId,
    pub cursor: ::std::num::NonZeroU64,
    pub kind: FreewayJoinRowKind,
    pub rights: ::std::vec::Vec<FreewayJoinRowRightsItem>,
    #[serde(rename = "sessionId")]
    pub session_id: FreewayJoinRowSessionId,
}
impl FreewayJoinRow {
    pub fn builder() -> builder::FreewayJoinRow {
        Default::default()
    }
}
#[doc = "`FreewayJoinRowClientId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct FreewayJoinRowClientId(::std::string::String);
impl ::std::ops::Deref for FreewayJoinRowClientId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<FreewayJoinRowClientId> for ::std::string::String {
    fn from(value: FreewayJoinRowClientId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for FreewayJoinRowClientId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for FreewayJoinRowClientId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayJoinRowClientId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayJoinRowClientId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for FreewayJoinRowClientId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`FreewayJoinRowKind`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"joined\","]
#[doc = "    \"left\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum FreewayJoinRowKind {
    #[serde(rename = "joined")]
    Joined,
    #[serde(rename = "left")]
    Left,
}
impl ::std::fmt::Display for FreewayJoinRowKind {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Joined => f.write_str("joined"),
            Self::Left => f.write_str("left"),
        }
    }
}
impl ::std::str::FromStr for FreewayJoinRowKind {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "joined" => Ok(Self::Joined),
            "left" => Ok(Self::Left),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for FreewayJoinRowKind {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayJoinRowKind {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayJoinRowKind {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`FreewayJoinRowRightsItem`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"geometry\","]
#[doc = "    \"geometryAdmin\","]
#[doc = "    \"input\","]
#[doc = "    \"read\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum FreewayJoinRowRightsItem {
    #[serde(rename = "geometry")]
    Geometry,
    #[serde(rename = "geometryAdmin")]
    GeometryAdmin,
    #[serde(rename = "input")]
    Input,
    #[serde(rename = "read")]
    Read,
}
impl ::std::fmt::Display for FreewayJoinRowRightsItem {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Geometry => f.write_str("geometry"),
            Self::GeometryAdmin => f.write_str("geometryAdmin"),
            Self::Input => f.write_str("input"),
            Self::Read => f.write_str("read"),
        }
    }
}
impl ::std::str::FromStr for FreewayJoinRowRightsItem {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "geometry" => Ok(Self::Geometry),
            "geometryAdmin" => Ok(Self::GeometryAdmin),
            "input" => Ok(Self::Input),
            "read" => Ok(Self::Read),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for FreewayJoinRowRightsItem {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayJoinRowRightsItem {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayJoinRowRightsItem {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`FreewayJoinRowSessionId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct FreewayJoinRowSessionId(::std::string::String);
impl ::std::ops::Deref for FreewayJoinRowSessionId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<FreewayJoinRowSessionId> for ::std::string::String {
    fn from(value: FreewayJoinRowSessionId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for FreewayJoinRowSessionId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for FreewayJoinRowSessionId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayJoinRowSessionId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayJoinRowSessionId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for FreewayJoinRowSessionId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`FreewayJoinsAckParams`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"through\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"through\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct FreewayJoinsAckParams {
    pub through: u64,
}
impl FreewayJoinsAckParams {
    pub fn builder() -> builder::FreewayJoinsAckParams {
        Default::default()
    }
}
#[doc = "`FreewayJoinsAckResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
#[serde(transparent)]
pub struct FreewayJoinsAckResult(pub ::serde_json::Map<::std::string::String, ::serde_json::Value>);
impl ::std::ops::Deref for FreewayJoinsAckResult {
    type Target = ::serde_json::Map<::std::string::String, ::serde_json::Value>;
    fn deref(&self) -> &::serde_json::Map<::std::string::String, ::serde_json::Value> {
        &self.0
    }
}
impl ::std::convert::From<FreewayJoinsAckResult>
    for ::serde_json::Map<::std::string::String, ::serde_json::Value>
{
    fn from(value: FreewayJoinsAckResult) -> Self {
        value.0
    }
}
impl ::std::convert::From<::serde_json::Map<::std::string::String, ::serde_json::Value>>
    for FreewayJoinsAckResult
{
    fn from(value: ::serde_json::Map<::std::string::String, ::serde_json::Value>) -> Self {
        Self(value)
    }
}
#[doc = "`FreewayJoinsFrame`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"dropped\","]
#[doc = "    \"floorBootId\","]
#[doc = "    \"rows\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"dropped\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"floorBootId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"rows\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/FreewayJoinRow\""]
#[doc = "      }"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct FreewayJoinsFrame {
    pub dropped: u64,
    #[serde(rename = "floorBootId")]
    pub floor_boot_id: FreewayJoinsFrameFloorBootId,
    pub rows: ::std::vec::Vec<FreewayJoinRow>,
}
impl FreewayJoinsFrame {
    pub fn builder() -> builder::FreewayJoinsFrame {
        Default::default()
    }
}
#[doc = "`FreewayJoinsFrameFloorBootId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct FreewayJoinsFrameFloorBootId(::std::string::String);
impl ::std::ops::Deref for FreewayJoinsFrameFloorBootId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<FreewayJoinsFrameFloorBootId> for ::std::string::String {
    fn from(value: FreewayJoinsFrameFloorBootId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for FreewayJoinsFrameFloorBootId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for FreewayJoinsFrameFloorBootId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayJoinsFrameFloorBootId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayJoinsFrameFloorBootId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for FreewayJoinsFrameFloorBootId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`FreewayLinkRow`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"deviceId\","]
#[doc = "    \"state\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"connectionType\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"deviceId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"rttMs\": {"]
#[doc = "      \"type\": \"number\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"state\": {"]
#[doc = "      \"$ref\": \"#/definitions/FreewayLinkState\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct FreewayLinkRow {
    #[serde(
        rename = "connectionType",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub connection_type: ::std::option::Option<FreewayLinkRowConnectionType>,
    #[serde(rename = "deviceId")]
    pub device_id: FreewayLinkRowDeviceId,
    #[serde(
        rename = "rttMs",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub rtt_ms: ::std::option::Option<f64>,
    pub state: FreewayLinkState,
}
impl FreewayLinkRow {
    pub fn builder() -> builder::FreewayLinkRow {
        Default::default()
    }
}
#[doc = "`FreewayLinkRowConnectionType`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct FreewayLinkRowConnectionType(::std::string::String);
impl ::std::ops::Deref for FreewayLinkRowConnectionType {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<FreewayLinkRowConnectionType> for ::std::string::String {
    fn from(value: FreewayLinkRowConnectionType) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for FreewayLinkRowConnectionType {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for FreewayLinkRowConnectionType {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayLinkRowConnectionType {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayLinkRowConnectionType {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for FreewayLinkRowConnectionType {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`FreewayLinkRowDeviceId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct FreewayLinkRowDeviceId(::std::string::String);
impl ::std::ops::Deref for FreewayLinkRowDeviceId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<FreewayLinkRowDeviceId> for ::std::string::String {
    fn from(value: FreewayLinkRowDeviceId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for FreewayLinkRowDeviceId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for FreewayLinkRowDeviceId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayLinkRowDeviceId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayLinkRowDeviceId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for FreewayLinkRowDeviceId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`FreewayLinkState`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"dialing\","]
#[doc = "    \"up\","]
#[doc = "    \"restarting\","]
#[doc = "    \"down\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum FreewayLinkState {
    #[serde(rename = "dialing")]
    Dialing,
    #[serde(rename = "up")]
    Up,
    #[serde(rename = "restarting")]
    Restarting,
    #[serde(rename = "down")]
    Down,
}
impl ::std::fmt::Display for FreewayLinkState {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Dialing => f.write_str("dialing"),
            Self::Up => f.write_str("up"),
            Self::Restarting => f.write_str("restarting"),
            Self::Down => f.write_str("down"),
        }
    }
}
impl ::std::str::FromStr for FreewayLinkState {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "dialing" => Ok(Self::Dialing),
            "up" => Ok(Self::Up),
            "restarting" => Ok(Self::Restarting),
            "down" => Ok(Self::Down),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for FreewayLinkState {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayLinkState {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayLinkState {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`FreewayRevokeParams`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"properties\": {"]
#[doc = "    \"clientId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct FreewayRevokeParams {
    #[serde(
        rename = "clientId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub client_id: ::std::option::Option<FreewayRevokeParamsClientId>,
}
impl ::std::default::Default for FreewayRevokeParams {
    fn default() -> Self {
        Self {
            client_id: Default::default(),
        }
    }
}
impl FreewayRevokeParams {
    pub fn builder() -> builder::FreewayRevokeParams {
        Default::default()
    }
}
#[doc = "`FreewayRevokeParamsClientId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct FreewayRevokeParamsClientId(::std::string::String);
impl ::std::ops::Deref for FreewayRevokeParamsClientId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<FreewayRevokeParamsClientId> for ::std::string::String {
    fn from(value: FreewayRevokeParamsClientId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for FreewayRevokeParamsClientId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for FreewayRevokeParamsClientId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayRevokeParamsClientId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayRevokeParamsClientId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for FreewayRevokeParamsClientId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`FreewayRevokeResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"closed\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"closed\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct FreewayRevokeResult {
    pub closed: u64,
}
impl FreewayRevokeResult {
    pub fn builder() -> builder::FreewayRevokeResult {
        Default::default()
    }
}
#[doc = "`FreewayState`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"floorBootId\","]
#[doc = "    \"links\","]
#[doc = "    \"revision\","]
#[doc = "    \"up\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"floorBootId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"freewayKeyHex\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"hostBootId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"keyGeneration\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"links\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/FreewayLinkRow\""]
#[doc = "      }"]
#[doc = "    },"]
#[doc = "    \"localSecret\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"pathSecret\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"port\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"maximum\": 65535.0,"]
#[doc = "      \"minimum\": 1.0"]
#[doc = "    },"]
#[doc = "    \"revision\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"up\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct FreewayState {
    #[serde(rename = "floorBootId")]
    pub floor_boot_id: FreewayStateFloorBootId,
    #[serde(
        rename = "freewayKeyHex",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub freeway_key_hex: ::std::option::Option<FreewayStateFreewayKeyHex>,
    #[serde(
        rename = "hostBootId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub host_boot_id: ::std::option::Option<FreewayStateHostBootId>,
    #[serde(
        rename = "keyGeneration",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub key_generation: ::std::option::Option<u64>,
    pub links: ::std::vec::Vec<FreewayLinkRow>,
    #[serde(
        rename = "localSecret",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub local_secret: ::std::option::Option<FreewayStateLocalSecret>,
    #[serde(
        rename = "pathSecret",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub path_secret: ::std::option::Option<FreewayStatePathSecret>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub port: ::std::option::Option<::std::num::NonZeroU64>,
    pub revision: u64,
    pub up: bool,
}
impl FreewayState {
    pub fn builder() -> builder::FreewayState {
        Default::default()
    }
}
#[doc = "`FreewayStateFloorBootId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct FreewayStateFloorBootId(::std::string::String);
impl ::std::ops::Deref for FreewayStateFloorBootId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<FreewayStateFloorBootId> for ::std::string::String {
    fn from(value: FreewayStateFloorBootId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for FreewayStateFloorBootId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for FreewayStateFloorBootId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayStateFloorBootId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayStateFloorBootId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for FreewayStateFloorBootId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`FreewayStateFreewayKeyHex`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct FreewayStateFreewayKeyHex(::std::string::String);
impl ::std::ops::Deref for FreewayStateFreewayKeyHex {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<FreewayStateFreewayKeyHex> for ::std::string::String {
    fn from(value: FreewayStateFreewayKeyHex) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for FreewayStateFreewayKeyHex {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for FreewayStateFreewayKeyHex {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayStateFreewayKeyHex {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayStateFreewayKeyHex {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for FreewayStateFreewayKeyHex {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`FreewayStateHostBootId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct FreewayStateHostBootId(::std::string::String);
impl ::std::ops::Deref for FreewayStateHostBootId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<FreewayStateHostBootId> for ::std::string::String {
    fn from(value: FreewayStateHostBootId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for FreewayStateHostBootId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for FreewayStateHostBootId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayStateHostBootId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayStateHostBootId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for FreewayStateHostBootId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`FreewayStateLocalSecret`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct FreewayStateLocalSecret(::std::string::String);
impl ::std::ops::Deref for FreewayStateLocalSecret {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<FreewayStateLocalSecret> for ::std::string::String {
    fn from(value: FreewayStateLocalSecret) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for FreewayStateLocalSecret {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for FreewayStateLocalSecret {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayStateLocalSecret {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayStateLocalSecret {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for FreewayStateLocalSecret {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`FreewayStatePathSecret`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct FreewayStatePathSecret(::std::string::String);
impl ::std::ops::Deref for FreewayStatePathSecret {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<FreewayStatePathSecret> for ::std::string::String {
    fn from(value: FreewayStatePathSecret) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for FreewayStatePathSecret {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for FreewayStatePathSecret {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for FreewayStatePathSecret {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for FreewayStatePathSecret {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for FreewayStatePathSecret {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`Hello`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"clientKind\","]
#[doc = "    \"contractsVersion\","]
#[doc = "    \"minCompatible\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"clientKind\": {"]
#[doc = "      \"$ref\": \"#/definitions/ClientKind\""]
#[doc = "    },"]
#[doc = "    \"contractsVersion\": {"]
#[doc = "      \"$ref\": \"#/definitions/SemverString\""]
#[doc = "    },"]
#[doc = "    \"credential\": {"]
#[doc = "      \"anyOf\": ["]
#[doc = "        {"]
#[doc = "          \"type\": \"string\""]
#[doc = "        },"]
#[doc = "        {"]
#[doc = "          \"$ref\": \"#/definitions/PairingMac\""]
#[doc = "        }"]
#[doc = "      ]"]
#[doc = "    },"]
#[doc = "    \"deviceId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"minCompatible\": {"]
#[doc = "      \"$ref\": \"#/definitions/SemverString\""]
#[doc = "    },"]
#[doc = "    \"userId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct Hello {
    #[serde(rename = "clientKind")]
    pub client_kind: ClientKind,
    #[serde(rename = "contractsVersion")]
    pub contracts_version: SemverString,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub credential: ::std::option::Option<HelloCredential>,
    #[serde(
        rename = "deviceId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub device_id: ::std::option::Option<::std::string::String>,
    #[serde(rename = "minCompatible")]
    pub min_compatible: SemverString,
    #[serde(
        rename = "userId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub user_id: ::std::option::Option<::std::string::String>,
}
impl Hello {
    pub fn builder() -> builder::Hello {
        Default::default()
    }
}
#[doc = "`HelloAck`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"contractsVersion\","]
#[doc = "    \"grantedScopes\","]
#[doc = "    \"serverKind\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"contractsVersion\": {"]
#[doc = "      \"$ref\": \"#/definitions/SemverString\""]
#[doc = "    },"]
#[doc = "    \"deviceId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"grantedScopes\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"type\": \"string\""]
#[doc = "      }"]
#[doc = "    },"]
#[doc = "    \"lastExit\": {"]
#[doc = "      \"$ref\": \"#/definitions/NativeLastExit\""]
#[doc = "    },"]
#[doc = "    \"lastManager\": {"]
#[doc = "      \"$ref\": \"#/definitions/NativeLastManager\""]
#[doc = "    },"]
#[doc = "    \"marks\": {"]
#[doc = "      \"type\": \"object\","]
#[doc = "      \"additionalProperties\": {"]
#[doc = "        \"type\": \"integer\","]
#[doc = "        \"minimum\": 0.0"]
#[doc = "      }"]
#[doc = "    },"]
#[doc = "    \"nativeBuild\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"pid\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 1.0"]
#[doc = "    },"]
#[doc = "    \"serverKind\": {"]
#[doc = "      \"$ref\": \"#/definitions/ServerKind\""]
#[doc = "    },"]
#[doc = "    \"serverMac\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"startedFor\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/TerminalStartedForEntry\""]
#[doc = "      },"]
#[doc = "      \"maxItems\": 1024"]
#[doc = "    },"]
#[doc = "    \"terminal\": {"]
#[doc = "      \"$ref\": \"#/definitions/TerminalEndpoints\""]
#[doc = "    },"]
#[doc = "    \"terminalMesh\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    },"]
#[doc = "    \"terminalRoutes\": {"]
#[doc = "      \"$ref\": \"#/definitions/TerminalRouteSnapshot\""]
#[doc = "    },"]
#[doc = "    \"userId\": {"]
#[doc = "      \"type\": ["]
#[doc = "        \"string\","]
#[doc = "        \"null\""]
#[doc = "      ]"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct HelloAck {
    #[serde(rename = "contractsVersion")]
    pub contracts_version: SemverString,
    #[serde(
        rename = "deviceId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub device_id: ::std::option::Option<::std::string::String>,
    #[serde(rename = "grantedScopes")]
    pub granted_scopes: ::std::vec::Vec<::std::string::String>,
    #[serde(
        rename = "lastExit",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub last_exit: ::std::option::Option<NativeLastExit>,
    #[serde(
        rename = "lastManager",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub last_manager: ::std::option::Option<NativeLastManager>,
    #[serde(
        default,
        skip_serializing_if = ":: std :: collections :: HashMap::is_empty"
    )]
    pub marks: ::std::collections::HashMap<::std::string::String, u64>,
    #[serde(
        rename = "nativeBuild",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub native_build: ::std::option::Option<::std::string::String>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub pid: ::std::option::Option<::std::num::NonZeroU64>,
    #[serde(rename = "serverKind")]
    pub server_kind: ServerKind,
    #[serde(
        rename = "serverMac",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub server_mac: ::std::option::Option<::std::string::String>,
    #[serde(
        rename = "startedFor",
        default,
        skip_serializing_if = "::std::vec::Vec::is_empty"
    )]
    pub started_for: ::std::vec::Vec<TerminalStartedForEntry>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub terminal: ::std::option::Option<TerminalEndpoints>,
    #[serde(
        rename = "terminalMesh",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub terminal_mesh: ::std::option::Option<bool>,
    #[serde(
        rename = "terminalRoutes",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub terminal_routes: ::std::option::Option<TerminalRouteSnapshot>,
    #[serde(
        rename = "userId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub user_id: ::std::option::Option<::std::string::String>,
}
impl HelloAck {
    pub fn builder() -> builder::HelloAck {
        Default::default()
    }
}
#[doc = "`HelloCredential`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"anyOf\": ["]
#[doc = "    {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    {"]
#[doc = "      \"$ref\": \"#/definitions/PairingMac\""]
#[doc = "    }"]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
#[serde(untagged)]
pub enum HelloCredential {
    String(::std::string::String),
    PairingMac(PairingMac),
}
impl ::std::convert::From<PairingMac> for HelloCredential {
    fn from(value: PairingMac) -> Self {
        Self::PairingMac(value)
    }
}
#[doc = "`LogAttributesV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"additionalProperties\": {"]
#[doc = "    \"$ref\": \"#/definitions/LogValueV1\""]
#[doc = "  }"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
#[serde(transparent)]
pub struct LogAttributesV1(pub ::std::collections::HashMap<::std::string::String, LogValueV1>);
impl ::std::ops::Deref for LogAttributesV1 {
    type Target = ::std::collections::HashMap<::std::string::String, LogValueV1>;
    fn deref(&self) -> &::std::collections::HashMap<::std::string::String, LogValueV1> {
        &self.0
    }
}
impl ::std::convert::From<LogAttributesV1>
    for ::std::collections::HashMap<::std::string::String, LogValueV1>
{
    fn from(value: LogAttributesV1) -> Self {
        value.0
    }
}
impl ::std::convert::From<::std::collections::HashMap<::std::string::String, LogValueV1>>
    for LogAttributesV1
{
    fn from(value: ::std::collections::HashMap<::std::string::String, LogValueV1>) -> Self {
        Self(value)
    }
}
#[doc = "`LogBoundedIdentityV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 256,"]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct LogBoundedIdentityV1(::std::string::String);
impl ::std::ops::Deref for LogBoundedIdentityV1 {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<LogBoundedIdentityV1> for ::std::string::String {
    fn from(value: LogBoundedIdentityV1) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for LogBoundedIdentityV1 {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 256usize {
            return Err("longer than 256 characters".into());
        }
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for LogBoundedIdentityV1 {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for LogBoundedIdentityV1 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for LogBoundedIdentityV1 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for LogBoundedIdentityV1 {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`LogErrorV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"message\","]
#[doc = "    \"type\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"causes\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/LogErrorV1\""]
#[doc = "      },"]
#[doc = "      \"maxItems\": 4"]
#[doc = "    },"]
#[doc = "    \"code\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"maxLength\": 256"]
#[doc = "    },"]
#[doc = "    \"message\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"maxLength\": 16384"]
#[doc = "    },"]
#[doc = "    \"stack\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"maxLength\": 32768"]
#[doc = "    },"]
#[doc = "    \"type\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"maxLength\": 256,"]
#[doc = "      \"minLength\": 1"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct LogErrorV1 {
    #[serde(default, skip_serializing_if = "::std::vec::Vec::is_empty")]
    pub causes: ::std::vec::Vec<LogErrorV1>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub code: ::std::option::Option<LogErrorV1Code>,
    pub message: LogErrorV1Message,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub stack: ::std::option::Option<LogErrorV1Stack>,
    #[serde(rename = "type")]
    pub type_: LogErrorV1Type,
}
impl LogErrorV1 {
    pub fn builder() -> builder::LogErrorV1 {
        Default::default()
    }
}
#[doc = "`LogErrorV1Code`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 256"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct LogErrorV1Code(::std::string::String);
impl ::std::ops::Deref for LogErrorV1Code {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<LogErrorV1Code> for ::std::string::String {
    fn from(value: LogErrorV1Code) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for LogErrorV1Code {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 256usize {
            return Err("longer than 256 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for LogErrorV1Code {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for LogErrorV1Code {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for LogErrorV1Code {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for LogErrorV1Code {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`LogErrorV1Message`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 16384"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct LogErrorV1Message(::std::string::String);
impl ::std::ops::Deref for LogErrorV1Message {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<LogErrorV1Message> for ::std::string::String {
    fn from(value: LogErrorV1Message) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for LogErrorV1Message {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 16384usize {
            return Err("longer than 16384 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for LogErrorV1Message {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for LogErrorV1Message {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for LogErrorV1Message {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for LogErrorV1Message {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`LogErrorV1Stack`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 32768"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct LogErrorV1Stack(::std::string::String);
impl ::std::ops::Deref for LogErrorV1Stack {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<LogErrorV1Stack> for ::std::string::String {
    fn from(value: LogErrorV1Stack) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for LogErrorV1Stack {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 32768usize {
            return Err("longer than 32768 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for LogErrorV1Stack {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for LogErrorV1Stack {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for LogErrorV1Stack {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for LogErrorV1Stack {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`LogErrorV1Type`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 256,"]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct LogErrorV1Type(::std::string::String);
impl ::std::ops::Deref for LogErrorV1Type {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<LogErrorV1Type> for ::std::string::String {
    fn from(value: LogErrorV1Type) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for LogErrorV1Type {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 256usize {
            return Err("longer than 256 characters".into());
        }
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for LogErrorV1Type {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for LogErrorV1Type {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for LogErrorV1Type {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for LogErrorV1Type {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`LogLevelNameV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"trace\","]
#[doc = "    \"debug\","]
#[doc = "    \"info\","]
#[doc = "    \"warn\","]
#[doc = "    \"error\","]
#[doc = "    \"fatal\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum LogLevelNameV1 {
    #[serde(rename = "trace")]
    Trace,
    #[serde(rename = "debug")]
    Debug,
    #[serde(rename = "info")]
    Info,
    #[serde(rename = "warn")]
    Warn,
    #[serde(rename = "error")]
    Error,
    #[serde(rename = "fatal")]
    Fatal,
}
impl ::std::fmt::Display for LogLevelNameV1 {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Trace => f.write_str("trace"),
            Self::Debug => f.write_str("debug"),
            Self::Info => f.write_str("info"),
            Self::Warn => f.write_str("warn"),
            Self::Error => f.write_str("error"),
            Self::Fatal => f.write_str("fatal"),
        }
    }
}
impl ::std::str::FromStr for LogLevelNameV1 {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "trace" => Ok(Self::Trace),
            "debug" => Ok(Self::Debug),
            "info" => Ok(Self::Info),
            "warn" => Ok(Self::Warn),
            "error" => Ok(Self::Error),
            "fatal" => Ok(Self::Fatal),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for LogLevelNameV1 {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for LogLevelNameV1 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for LogLevelNameV1 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`LogLevelV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"integer\","]
#[doc = "  \"enum\": ["]
#[doc = "    10,"]
#[doc = "    20,"]
#[doc = "    30,"]
#[doc = "    40,"]
#[doc = "    50,"]
#[doc = "    60"]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug)]
#[serde(transparent)]
pub struct LogLevelV1(i64);
impl ::std::ops::Deref for LogLevelV1 {
    type Target = i64;
    fn deref(&self) -> &i64 {
        &self.0
    }
}
impl ::std::convert::From<LogLevelV1> for i64 {
    fn from(value: LogLevelV1) -> Self {
        value.0
    }
}
impl ::std::convert::TryFrom<i64> for LogLevelV1 {
    type Error = self::error::ConversionError;
    fn try_from(value: i64) -> ::std::result::Result<Self, self::error::ConversionError> {
        if ![10_i64, 20_i64, 30_i64, 40_i64, 50_i64, 60_i64].contains(&value) {
            Err("invalid value".into())
        } else {
            Ok(Self(value))
        }
    }
}
impl<'de> ::serde::Deserialize<'de> for LogLevelV1 {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        Self::try_from(<i64>::deserialize(deserializer)?)
            .map_err(|e| <D::Error as ::serde::de::Error>::custom(e.to_string()))
    }
}
#[doc = "vibefield.logging.contract.v1"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"description\": \"vibefield.logging.contract.v1\","]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"bootId\","]
#[doc = "    \"component\","]
#[doc = "    \"event\","]
#[doc = "    \"instanceId\","]
#[doc = "    \"level\","]
#[doc = "    \"msg\","]
#[doc = "    \"pid\","]
#[doc = "    \"role\","]
#[doc = "    \"seq\","]
#[doc = "    \"service\","]
#[doc = "    \"severity\","]
#[doc = "    \"time\","]
#[doc = "    \"v\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"attrs\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogAttributesV1\""]
#[doc = "    },"]
#[doc = "    \"bootId\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogBoundedIdentityV1\""]
#[doc = "    },"]
#[doc = "    \"component\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"maxLength\": 160,"]
#[doc = "      \"minLength\": 1,"]
#[doc = "      \"pattern\": \"^[a-z][a-z0-9_-]*(?:[.:][a-z][a-z0-9_-]*)*$\""]
#[doc = "    },"]
#[doc = "    \"deviceId\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogBoundedIdentityV1\""]
#[doc = "    },"]
#[doc = "    \"docId\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogBoundedIdentityV1\""]
#[doc = "    },"]
#[doc = "    \"err\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogErrorV1\""]
#[doc = "    },"]
#[doc = "    \"event\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"maxLength\": 192,"]
#[doc = "      \"minLength\": 3,"]
#[doc = "      \"pattern\": \"^[a-z][a-z0-9_]*(?:\\\\.[a-z][a-z0-9_]*)+$\""]
#[doc = "    },"]
#[doc = "    \"instanceId\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogBoundedIdentityV1\""]
#[doc = "    },"]
#[doc = "    \"level\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogLevelV1\""]
#[doc = "    },"]
#[doc = "    \"msg\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"maxLength\": 16384"]
#[doc = "    },"]
#[doc = "    \"observedTime\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"operationId\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogBoundedIdentityV1\""]
#[doc = "    },"]
#[doc = "    \"pid\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"plugin\": {"]
#[doc = "      \"$ref\": \"#/definitions/PluginLogProvenanceV1\""]
#[doc = "    },"]
#[doc = "    \"requestId\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogBoundedIdentityV1\""]
#[doc = "    },"]
#[doc = "    \"role\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogRoleV1\""]
#[doc = "    },"]
#[doc = "    \"seq\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"service\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogServiceV1\""]
#[doc = "    },"]
#[doc = "    \"sessionId\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogBoundedIdentityV1\""]
#[doc = "    },"]
#[doc = "    \"severity\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSeverityV1\""]
#[doc = "    },"]
#[doc = "    \"spanId\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogBoundedIdentityV1\""]
#[doc = "    },"]
#[doc = "    \"time\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"traceId\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogBoundedIdentityV1\""]
#[doc = "    },"]
#[doc = "    \"truncation\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogTruncationV1\""]
#[doc = "    },"]
#[doc = "    \"v\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSchemaVersionV1\""]
#[doc = "    },"]
#[doc = "    \"windowId\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogBoundedIdentityV1\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct LogRecordV1 {
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub attrs: ::std::option::Option<LogAttributesV1>,
    #[serde(rename = "bootId")]
    pub boot_id: LogBoundedIdentityV1,
    pub component: LogRecordV1Component,
    #[serde(
        rename = "deviceId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub device_id: ::std::option::Option<LogBoundedIdentityV1>,
    #[serde(
        rename = "docId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub doc_id: ::std::option::Option<LogBoundedIdentityV1>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub err: ::std::option::Option<LogErrorV1>,
    pub event: LogRecordV1Event,
    #[serde(rename = "instanceId")]
    pub instance_id: LogBoundedIdentityV1,
    pub level: LogLevelV1,
    pub msg: LogRecordV1Msg,
    #[serde(
        rename = "observedTime",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub observed_time: ::std::option::Option<LogSafeIntegerV1>,
    #[serde(
        rename = "operationId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub operation_id: ::std::option::Option<LogBoundedIdentityV1>,
    pub pid: LogSafeIntegerV1,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub plugin: ::std::option::Option<PluginLogProvenanceV1>,
    #[serde(
        rename = "requestId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub request_id: ::std::option::Option<LogBoundedIdentityV1>,
    pub role: LogRoleV1,
    pub seq: LogSafeIntegerV1,
    pub service: LogServiceV1,
    #[serde(
        rename = "sessionId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub session_id: ::std::option::Option<LogBoundedIdentityV1>,
    pub severity: LogSeverityV1,
    #[serde(
        rename = "spanId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub span_id: ::std::option::Option<LogBoundedIdentityV1>,
    pub time: LogSafeIntegerV1,
    #[serde(
        rename = "traceId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub trace_id: ::std::option::Option<LogBoundedIdentityV1>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub truncation: ::std::option::Option<LogTruncationV1>,
    pub v: LogSchemaVersionV1,
    #[serde(
        rename = "windowId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub window_id: ::std::option::Option<LogBoundedIdentityV1>,
}
impl LogRecordV1 {
    pub fn builder() -> builder::LogRecordV1 {
        Default::default()
    }
}
#[doc = "`LogRecordV1Component`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 160,"]
#[doc = "  \"minLength\": 1,"]
#[doc = "  \"pattern\": \"^[a-z][a-z0-9_-]*(?:[.:][a-z][a-z0-9_-]*)*$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct LogRecordV1Component(::std::string::String);
impl ::std::ops::Deref for LogRecordV1Component {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<LogRecordV1Component> for ::std::string::String {
    fn from(value: LogRecordV1Component) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for LogRecordV1Component {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 160usize {
            return Err("longer than 160 characters".into());
        }
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| {
                ::regress::Regex::new("^[a-z][a-z0-9_-]*(?:[.:][a-z][a-z0-9_-]*)*$").unwrap()
            });
        if PATTERN.find(value).is_none() {
            return Err(
                "doesn't match pattern \"^[a-z][a-z0-9_-]*(?:[.:][a-z][a-z0-9_-]*)*$\"".into(),
            );
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for LogRecordV1Component {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for LogRecordV1Component {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for LogRecordV1Component {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for LogRecordV1Component {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`LogRecordV1Event`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 192,"]
#[doc = "  \"minLength\": 3,"]
#[doc = "  \"pattern\": \"^[a-z][a-z0-9_]*(?:\\\\.[a-z][a-z0-9_]*)+$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct LogRecordV1Event(::std::string::String);
impl ::std::ops::Deref for LogRecordV1Event {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<LogRecordV1Event> for ::std::string::String {
    fn from(value: LogRecordV1Event) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for LogRecordV1Event {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 192usize {
            return Err("longer than 192 characters".into());
        }
        if value.chars().count() < 3usize {
            return Err("shorter than 3 characters".into());
        }
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| {
                ::regress::Regex::new("^[a-z][a-z0-9_]*(?:\\.[a-z][a-z0-9_]*)+$").unwrap()
            });
        if PATTERN.find(value).is_none() {
            return Err(
                "doesn't match pattern \"^[a-z][a-z0-9_]*(?:\\.[a-z][a-z0-9_]*)+$\"".into(),
            );
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for LogRecordV1Event {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for LogRecordV1Event {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for LogRecordV1Event {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for LogRecordV1Event {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`LogRecordV1Msg`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 16384"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct LogRecordV1Msg(::std::string::String);
impl ::std::ops::Deref for LogRecordV1Msg {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<LogRecordV1Msg> for ::std::string::String {
    fn from(value: LogRecordV1Msg) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for LogRecordV1Msg {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 16384usize {
            return Err("longer than 16384 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for LogRecordV1Msg {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for LogRecordV1Msg {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for LogRecordV1Msg {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for LogRecordV1Msg {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`LogRoleV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"main\","]
#[doc = "    \"renderer\","]
#[doc = "    \"utility\","]
#[doc = "    \"daemon\","]
#[doc = "    \"worker\","]
#[doc = "    \"sidecar\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum LogRoleV1 {
    #[serde(rename = "main")]
    Main,
    #[serde(rename = "renderer")]
    Renderer,
    #[serde(rename = "utility")]
    Utility,
    #[serde(rename = "daemon")]
    Daemon,
    #[serde(rename = "worker")]
    Worker,
    #[serde(rename = "sidecar")]
    Sidecar,
}
impl ::std::fmt::Display for LogRoleV1 {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Main => f.write_str("main"),
            Self::Renderer => f.write_str("renderer"),
            Self::Utility => f.write_str("utility"),
            Self::Daemon => f.write_str("daemon"),
            Self::Worker => f.write_str("worker"),
            Self::Sidecar => f.write_str("sidecar"),
        }
    }
}
impl ::std::str::FromStr for LogRoleV1 {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "main" => Ok(Self::Main),
            "renderer" => Ok(Self::Renderer),
            "utility" => Ok(Self::Utility),
            "daemon" => Ok(Self::Daemon),
            "worker" => Ok(Self::Worker),
            "sidecar" => Ok(Self::Sidecar),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for LogRoleV1 {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for LogRoleV1 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for LogRoleV1 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`LogSafeIntegerV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"integer\","]
#[doc = "  \"maximum\": 9007199254740991.0,"]
#[doc = "  \"minimum\": 0.0"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
#[serde(transparent)]
pub struct LogSafeIntegerV1(pub i64);
impl ::std::ops::Deref for LogSafeIntegerV1 {
    type Target = i64;
    fn deref(&self) -> &i64 {
        &self.0
    }
}
impl ::std::convert::From<LogSafeIntegerV1> for i64 {
    fn from(value: LogSafeIntegerV1) -> Self {
        value.0
    }
}
impl ::std::convert::From<i64> for LogSafeIntegerV1 {
    fn from(value: i64) -> Self {
        Self(value)
    }
}
impl ::std::str::FromStr for LogSafeIntegerV1 {
    type Err = <i64 as ::std::str::FromStr>::Err;
    fn from_str(value: &str) -> ::std::result::Result<Self, Self::Err> {
        Ok(Self(value.parse()?))
    }
}
impl ::std::convert::TryFrom<&str> for LogSafeIntegerV1 {
    type Error = <i64 as ::std::str::FromStr>::Err;
    fn try_from(value: &str) -> ::std::result::Result<Self, Self::Error> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<String> for LogSafeIntegerV1 {
    type Error = <i64 as ::std::str::FromStr>::Err;
    fn try_from(value: String) -> ::std::result::Result<Self, Self::Error> {
        value.parse()
    }
}
impl ::std::fmt::Display for LogSafeIntegerV1 {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        self.0.fmt(f)
    }
}
#[doc = "`LogSchemaVersionV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"integer\","]
#[doc = "  \"maximum\": 1.0,"]
#[doc = "  \"minimum\": 1.0"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
#[serde(transparent)]
pub struct LogSchemaVersionV1(pub ::std::num::NonZeroU64);
impl ::std::ops::Deref for LogSchemaVersionV1 {
    type Target = ::std::num::NonZeroU64;
    fn deref(&self) -> &::std::num::NonZeroU64 {
        &self.0
    }
}
impl ::std::convert::From<LogSchemaVersionV1> for ::std::num::NonZeroU64 {
    fn from(value: LogSchemaVersionV1) -> Self {
        value.0
    }
}
impl ::std::convert::From<::std::num::NonZeroU64> for LogSchemaVersionV1 {
    fn from(value: ::std::num::NonZeroU64) -> Self {
        Self(value)
    }
}
impl ::std::str::FromStr for LogSchemaVersionV1 {
    type Err = <::std::num::NonZeroU64 as ::std::str::FromStr>::Err;
    fn from_str(value: &str) -> ::std::result::Result<Self, Self::Err> {
        Ok(Self(value.parse()?))
    }
}
impl ::std::convert::TryFrom<&str> for LogSchemaVersionV1 {
    type Error = <::std::num::NonZeroU64 as ::std::str::FromStr>::Err;
    fn try_from(value: &str) -> ::std::result::Result<Self, Self::Error> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<String> for LogSchemaVersionV1 {
    type Error = <::std::num::NonZeroU64 as ::std::str::FromStr>::Err;
    fn try_from(value: String) -> ::std::result::Result<Self, Self::Error> {
        value.parse()
    }
}
impl ::std::fmt::Display for LogSchemaVersionV1 {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        self.0.fmt(f)
    }
}
#[doc = "`LogServiceV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"desktop\","]
#[doc = "    \"renderer\","]
#[doc = "    \"utility\","]
#[doc = "    \"fieldd\","]
#[doc = "    \"field-native\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum LogServiceV1 {
    #[serde(rename = "desktop")]
    Desktop,
    #[serde(rename = "renderer")]
    Renderer,
    #[serde(rename = "utility")]
    Utility,
    #[serde(rename = "fieldd")]
    Fieldd,
    #[serde(rename = "field-native")]
    FieldNative,
}
impl ::std::fmt::Display for LogServiceV1 {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Desktop => f.write_str("desktop"),
            Self::Renderer => f.write_str("renderer"),
            Self::Utility => f.write_str("utility"),
            Self::Fieldd => f.write_str("fieldd"),
            Self::FieldNative => f.write_str("field-native"),
        }
    }
}
impl ::std::str::FromStr for LogServiceV1 {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "desktop" => Ok(Self::Desktop),
            "renderer" => Ok(Self::Renderer),
            "utility" => Ok(Self::Utility),
            "fieldd" => Ok(Self::Fieldd),
            "field-native" => Ok(Self::FieldNative),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for LogServiceV1 {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for LogServiceV1 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for LogServiceV1 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`LogSeverityV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"TRACE\","]
#[doc = "    \"DEBUG\","]
#[doc = "    \"INFO\","]
#[doc = "    \"WARN\","]
#[doc = "    \"ERROR\","]
#[doc = "    \"FATAL\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum LogSeverityV1 {
    #[serde(rename = "TRACE")]
    Trace,
    #[serde(rename = "DEBUG")]
    Debug,
    #[serde(rename = "INFO")]
    Info,
    #[serde(rename = "WARN")]
    Warn,
    #[serde(rename = "ERROR")]
    Error,
    #[serde(rename = "FATAL")]
    Fatal,
}
impl ::std::fmt::Display for LogSeverityV1 {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Trace => f.write_str("TRACE"),
            Self::Debug => f.write_str("DEBUG"),
            Self::Info => f.write_str("INFO"),
            Self::Warn => f.write_str("WARN"),
            Self::Error => f.write_str("ERROR"),
            Self::Fatal => f.write_str("FATAL"),
        }
    }
}
impl ::std::str::FromStr for LogSeverityV1 {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "TRACE" => Ok(Self::Trace),
            "DEBUG" => Ok(Self::Debug),
            "INFO" => Ok(Self::Info),
            "WARN" => Ok(Self::Warn),
            "ERROR" => Ok(Self::Error),
            "FATAL" => Ok(Self::Fatal),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for LogSeverityV1 {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for LogSeverityV1 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for LogSeverityV1 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`LogStreamV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"system/desktop\","]
#[doc = "    \"system/renderer\","]
#[doc = "    \"system/utility\","]
#[doc = "    \"system/fieldd\","]
#[doc = "    \"system/field-native\","]
#[doc = "    \"plugins/renderer\","]
#[doc = "    \"plugins/service\","]
#[doc = "    \"plugins/utility\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum LogStreamV1 {
    #[serde(rename = "system/desktop")]
    SystemDesktop,
    #[serde(rename = "system/renderer")]
    SystemRenderer,
    #[serde(rename = "system/utility")]
    SystemUtility,
    #[serde(rename = "system/fieldd")]
    SystemFieldd,
    #[serde(rename = "system/field-native")]
    SystemFieldNative,
    #[serde(rename = "plugins/renderer")]
    PluginsRenderer,
    #[serde(rename = "plugins/service")]
    PluginsService,
    #[serde(rename = "plugins/utility")]
    PluginsUtility,
}
impl ::std::fmt::Display for LogStreamV1 {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::SystemDesktop => f.write_str("system/desktop"),
            Self::SystemRenderer => f.write_str("system/renderer"),
            Self::SystemUtility => f.write_str("system/utility"),
            Self::SystemFieldd => f.write_str("system/fieldd"),
            Self::SystemFieldNative => f.write_str("system/field-native"),
            Self::PluginsRenderer => f.write_str("plugins/renderer"),
            Self::PluginsService => f.write_str("plugins/service"),
            Self::PluginsUtility => f.write_str("plugins/utility"),
        }
    }
}
impl ::std::str::FromStr for LogStreamV1 {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "system/desktop" => Ok(Self::SystemDesktop),
            "system/renderer" => Ok(Self::SystemRenderer),
            "system/utility" => Ok(Self::SystemUtility),
            "system/fieldd" => Ok(Self::SystemFieldd),
            "system/field-native" => Ok(Self::SystemFieldNative),
            "plugins/renderer" => Ok(Self::PluginsRenderer),
            "plugins/service" => Ok(Self::PluginsService),
            "plugins/utility" => Ok(Self::PluginsUtility),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for LogStreamV1 {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for LogStreamV1 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for LogStreamV1 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`LogTruncationReasonV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"record-bytes\","]
#[doc = "    \"message-bytes\","]
#[doc = "    \"string-bytes\","]
#[doc = "    \"object-depth\","]
#[doc = "    \"object-keys\","]
#[doc = "    \"array-items\","]
#[doc = "    \"error-causes\","]
#[doc = "    \"partial-line\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum LogTruncationReasonV1 {
    #[serde(rename = "record-bytes")]
    RecordBytes,
    #[serde(rename = "message-bytes")]
    MessageBytes,
    #[serde(rename = "string-bytes")]
    StringBytes,
    #[serde(rename = "object-depth")]
    ObjectDepth,
    #[serde(rename = "object-keys")]
    ObjectKeys,
    #[serde(rename = "array-items")]
    ArrayItems,
    #[serde(rename = "error-causes")]
    ErrorCauses,
    #[serde(rename = "partial-line")]
    PartialLine,
}
impl ::std::fmt::Display for LogTruncationReasonV1 {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::RecordBytes => f.write_str("record-bytes"),
            Self::MessageBytes => f.write_str("message-bytes"),
            Self::StringBytes => f.write_str("string-bytes"),
            Self::ObjectDepth => f.write_str("object-depth"),
            Self::ObjectKeys => f.write_str("object-keys"),
            Self::ArrayItems => f.write_str("array-items"),
            Self::ErrorCauses => f.write_str("error-causes"),
            Self::PartialLine => f.write_str("partial-line"),
        }
    }
}
impl ::std::str::FromStr for LogTruncationReasonV1 {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "record-bytes" => Ok(Self::RecordBytes),
            "message-bytes" => Ok(Self::MessageBytes),
            "string-bytes" => Ok(Self::StringBytes),
            "object-depth" => Ok(Self::ObjectDepth),
            "object-keys" => Ok(Self::ObjectKeys),
            "array-items" => Ok(Self::ArrayItems),
            "error-causes" => Ok(Self::ErrorCauses),
            "partial-line" => Ok(Self::PartialLine),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for LogTruncationReasonV1 {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for LogTruncationReasonV1 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for LogTruncationReasonV1 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`LogTruncationV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"reasons\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"droppedBytes\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"droppedItems\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"fields\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"type\": \"string\","]
#[doc = "        \"maxLength\": 160,"]
#[doc = "        \"minLength\": 1"]
#[doc = "      },"]
#[doc = "      \"maxItems\": 32"]
#[doc = "    },"]
#[doc = "    \"originalBytes\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"originalItems\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"reasons\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/LogTruncationReasonV1\""]
#[doc = "      },"]
#[doc = "      \"maxItems\": 8,"]
#[doc = "      \"minItems\": 1"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct LogTruncationV1 {
    #[serde(
        rename = "droppedBytes",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub dropped_bytes: ::std::option::Option<LogSafeIntegerV1>,
    #[serde(
        rename = "droppedItems",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub dropped_items: ::std::option::Option<LogSafeIntegerV1>,
    #[serde(default, skip_serializing_if = "::std::vec::Vec::is_empty")]
    pub fields: ::std::vec::Vec<LogTruncationV1FieldsItem>,
    #[serde(
        rename = "originalBytes",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub original_bytes: ::std::option::Option<LogSafeIntegerV1>,
    #[serde(
        rename = "originalItems",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub original_items: ::std::option::Option<LogSafeIntegerV1>,
    pub reasons: ::std::vec::Vec<LogTruncationReasonV1>,
}
impl LogTruncationV1 {
    pub fn builder() -> builder::LogTruncationV1 {
        Default::default()
    }
}
#[doc = "`LogTruncationV1FieldsItem`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 160,"]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct LogTruncationV1FieldsItem(::std::string::String);
impl ::std::ops::Deref for LogTruncationV1FieldsItem {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<LogTruncationV1FieldsItem> for ::std::string::String {
    fn from(value: LogTruncationV1FieldsItem) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for LogTruncationV1FieldsItem {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 160usize {
            return Err("longer than 160 characters".into());
        }
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for LogTruncationV1FieldsItem {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for LogTruncationV1FieldsItem {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for LogTruncationV1FieldsItem {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for LogTruncationV1FieldsItem {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`LogValueV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
#[serde(transparent)]
pub struct LogValueV1(pub ::serde_json::Value);
impl ::std::ops::Deref for LogValueV1 {
    type Target = ::serde_json::Value;
    fn deref(&self) -> &::serde_json::Value {
        &self.0
    }
}
impl ::std::convert::From<LogValueV1> for ::serde_json::Value {
    fn from(value: LogValueV1) -> Self {
        value.0
    }
}
impl ::std::convert::From<::serde_json::Value> for LogValueV1 {
    fn from(value: ::serde_json::Value) -> Self {
        Self(value)
    }
}
#[doc = "`LoggingBufferHealthV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"bytes\","]
#[doc = "    \"capacityBytes\","]
#[doc = "    \"capacityRecords\","]
#[doc = "    \"highWaterBytes\","]
#[doc = "    \"highWaterRecords\","]
#[doc = "    \"records\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"bytes\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"capacityBytes\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"capacityRecords\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"highWaterBytes\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"highWaterRecords\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"records\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct LoggingBufferHealthV1 {
    pub bytes: LogSafeIntegerV1,
    #[serde(rename = "capacityBytes")]
    pub capacity_bytes: LogSafeIntegerV1,
    #[serde(rename = "capacityRecords")]
    pub capacity_records: LogSafeIntegerV1,
    #[serde(rename = "highWaterBytes")]
    pub high_water_bytes: LogSafeIntegerV1,
    #[serde(rename = "highWaterRecords")]
    pub high_water_records: LogSafeIntegerV1,
    pub records: LogSafeIntegerV1,
}
impl LoggingBufferHealthV1 {
    pub fn builder() -> builder::LoggingBufferHealthV1 {
        Default::default()
    }
}
#[doc = "`LoggingCountersV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"accepted\","]
#[doc = "    \"bytesWritten\","]
#[doc = "    \"cleanupDeletions\","]
#[doc = "    \"droppedDebug\","]
#[doc = "    \"droppedError\","]
#[doc = "    \"droppedInfo\","]
#[doc = "    \"droppedTrace\","]
#[doc = "    \"droppedWarn\","]
#[doc = "    \"emergencyFallbacks\","]
#[doc = "    \"rejected\","]
#[doc = "    \"rotations\","]
#[doc = "    \"truncated\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"accepted\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"bytesWritten\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"cleanupDeletions\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"droppedDebug\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"droppedError\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"droppedInfo\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"droppedTrace\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"droppedWarn\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"emergencyFallbacks\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"rejected\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"rotations\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"truncated\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct LoggingCountersV1 {
    pub accepted: LogSafeIntegerV1,
    #[serde(rename = "bytesWritten")]
    pub bytes_written: LogSafeIntegerV1,
    #[serde(rename = "cleanupDeletions")]
    pub cleanup_deletions: LogSafeIntegerV1,
    #[serde(rename = "droppedDebug")]
    pub dropped_debug: LogSafeIntegerV1,
    #[serde(rename = "droppedError")]
    pub dropped_error: LogSafeIntegerV1,
    #[serde(rename = "droppedInfo")]
    pub dropped_info: LogSafeIntegerV1,
    #[serde(rename = "droppedTrace")]
    pub dropped_trace: LogSafeIntegerV1,
    #[serde(rename = "droppedWarn")]
    pub dropped_warn: LogSafeIntegerV1,
    #[serde(rename = "emergencyFallbacks")]
    pub emergency_fallbacks: LogSafeIntegerV1,
    pub rejected: LogSafeIntegerV1,
    pub rotations: LogSafeIntegerV1,
    pub truncated: LogSafeIntegerV1,
}
impl LoggingCountersV1 {
    pub fn builder() -> builder::LoggingCountersV1 {
        Default::default()
    }
}
#[doc = "`LoggingFailureV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"kind\","]
#[doc = "    \"message\","]
#[doc = "    \"time\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"kind\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"enum\": ["]
#[doc = "        \"enospc\","]
#[doc = "        \"eacces\","]
#[doc = "        \"read-only\","]
#[doc = "        \"rename\","]
#[doc = "        \"write\","]
#[doc = "        \"flush\","]
#[doc = "        \"close\","]
#[doc = "        \"writer-conflict\","]
#[doc = "        \"unknown\""]
#[doc = "      ]"]
#[doc = "    },"]
#[doc = "    \"message\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"maxLength\": 500"]
#[doc = "    },"]
#[doc = "    \"time\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct LoggingFailureV1 {
    pub kind: LoggingFailureV1Kind,
    pub message: LoggingFailureV1Message,
    pub time: LogSafeIntegerV1,
}
impl LoggingFailureV1 {
    pub fn builder() -> builder::LoggingFailureV1 {
        Default::default()
    }
}
#[doc = "`LoggingFailureV1Kind`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"enospc\","]
#[doc = "    \"eacces\","]
#[doc = "    \"read-only\","]
#[doc = "    \"rename\","]
#[doc = "    \"write\","]
#[doc = "    \"flush\","]
#[doc = "    \"close\","]
#[doc = "    \"writer-conflict\","]
#[doc = "    \"unknown\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum LoggingFailureV1Kind {
    #[serde(rename = "enospc")]
    Enospc,
    #[serde(rename = "eacces")]
    Eacces,
    #[serde(rename = "read-only")]
    ReadOnly,
    #[serde(rename = "rename")]
    Rename,
    #[serde(rename = "write")]
    Write,
    #[serde(rename = "flush")]
    Flush,
    #[serde(rename = "close")]
    Close,
    #[serde(rename = "writer-conflict")]
    WriterConflict,
    #[serde(rename = "unknown")]
    Unknown,
}
impl ::std::fmt::Display for LoggingFailureV1Kind {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Enospc => f.write_str("enospc"),
            Self::Eacces => f.write_str("eacces"),
            Self::ReadOnly => f.write_str("read-only"),
            Self::Rename => f.write_str("rename"),
            Self::Write => f.write_str("write"),
            Self::Flush => f.write_str("flush"),
            Self::Close => f.write_str("close"),
            Self::WriterConflict => f.write_str("writer-conflict"),
            Self::Unknown => f.write_str("unknown"),
        }
    }
}
impl ::std::str::FromStr for LoggingFailureV1Kind {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "enospc" => Ok(Self::Enospc),
            "eacces" => Ok(Self::Eacces),
            "read-only" => Ok(Self::ReadOnly),
            "rename" => Ok(Self::Rename),
            "write" => Ok(Self::Write),
            "flush" => Ok(Self::Flush),
            "close" => Ok(Self::Close),
            "writer-conflict" => Ok(Self::WriterConflict),
            "unknown" => Ok(Self::Unknown),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for LoggingFailureV1Kind {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for LoggingFailureV1Kind {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for LoggingFailureV1Kind {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`LoggingFailureV1Message`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 500"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct LoggingFailureV1Message(::std::string::String);
impl ::std::ops::Deref for LoggingFailureV1Message {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<LoggingFailureV1Message> for ::std::string::String {
    fn from(value: LoggingFailureV1Message) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for LoggingFailureV1Message {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 500usize {
            return Err("longer than 500 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for LoggingFailureV1Message {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for LoggingFailureV1Message {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for LoggingFailureV1Message {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for LoggingFailureV1Message {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "vibefield.logging.health.contract.v1"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"description\": \"vibefield.logging.health.contract.v1\","]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"activeLeaseCount\","]
#[doc = "    \"activeSegmentBytes\","]
#[doc = "    \"bootId\","]
#[doc = "    \"counters\","]
#[doc = "    \"currentLevel\","]
#[doc = "    \"instanceId\","]
#[doc = "    \"queue\","]
#[doc = "    \"ring\","]
#[doc = "    \"service\","]
#[doc = "    \"stream\","]
#[doc = "    \"v\","]
#[doc = "    \"writerState\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"activeLeaseCount\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"activeSegmentBytes\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"bootId\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogBoundedIdentityV1\""]
#[doc = "    },"]
#[doc = "    \"counters\": {"]
#[doc = "      \"$ref\": \"#/definitions/LoggingCountersV1\""]
#[doc = "    },"]
#[doc = "    \"currentLevel\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogLevelNameV1\""]
#[doc = "    },"]
#[doc = "    \"instanceId\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogBoundedIdentityV1\""]
#[doc = "    },"]
#[doc = "    \"lastFailure\": {"]
#[doc = "      \"$ref\": \"#/definitions/LoggingFailureV1\""]
#[doc = "    },"]
#[doc = "    \"lastWriteAt\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSafeIntegerV1\""]
#[doc = "    },"]
#[doc = "    \"queue\": {"]
#[doc = "      \"$ref\": \"#/definitions/LoggingBufferHealthV1\""]
#[doc = "    },"]
#[doc = "    \"ring\": {"]
#[doc = "      \"$ref\": \"#/definitions/LoggingBufferHealthV1\""]
#[doc = "    },"]
#[doc = "    \"service\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogServiceV1\""]
#[doc = "    },"]
#[doc = "    \"stream\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogStreamV1\""]
#[doc = "    },"]
#[doc = "    \"v\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogSchemaVersionV1\""]
#[doc = "    },"]
#[doc = "    \"writerState\": {"]
#[doc = "      \"$ref\": \"#/definitions/LoggingWriterStateV1\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct LoggingHealthV1 {
    #[serde(rename = "activeLeaseCount")]
    pub active_lease_count: LogSafeIntegerV1,
    #[serde(rename = "activeSegmentBytes")]
    pub active_segment_bytes: LogSafeIntegerV1,
    #[serde(rename = "bootId")]
    pub boot_id: LogBoundedIdentityV1,
    pub counters: LoggingCountersV1,
    #[serde(rename = "currentLevel")]
    pub current_level: LogLevelNameV1,
    #[serde(rename = "instanceId")]
    pub instance_id: LogBoundedIdentityV1,
    #[serde(
        rename = "lastFailure",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub last_failure: ::std::option::Option<LoggingFailureV1>,
    #[serde(
        rename = "lastWriteAt",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub last_write_at: ::std::option::Option<LogSafeIntegerV1>,
    pub queue: LoggingBufferHealthV1,
    pub ring: LoggingBufferHealthV1,
    pub service: LogServiceV1,
    pub stream: LogStreamV1,
    pub v: LogSchemaVersionV1,
    #[serde(rename = "writerState")]
    pub writer_state: LoggingWriterStateV1,
}
impl LoggingHealthV1 {
    pub fn builder() -> builder::LoggingHealthV1 {
        Default::default()
    }
}
#[doc = "`LoggingWriterStateV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"starting\","]
#[doc = "    \"healthy\","]
#[doc = "    \"degraded\","]
#[doc = "    \"closed\","]
#[doc = "    \"writer-conflict\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum LoggingWriterStateV1 {
    #[serde(rename = "starting")]
    Starting,
    #[serde(rename = "healthy")]
    Healthy,
    #[serde(rename = "degraded")]
    Degraded,
    #[serde(rename = "closed")]
    Closed,
    #[serde(rename = "writer-conflict")]
    WriterConflict,
}
impl ::std::fmt::Display for LoggingWriterStateV1 {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Starting => f.write_str("starting"),
            Self::Healthy => f.write_str("healthy"),
            Self::Degraded => f.write_str("degraded"),
            Self::Closed => f.write_str("closed"),
            Self::WriterConflict => f.write_str("writer-conflict"),
        }
    }
}
impl ::std::str::FromStr for LoggingWriterStateV1 {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "starting" => Ok(Self::Starting),
            "healthy" => Ok(Self::Healthy),
            "degraded" => Ok(Self::Degraded),
            "closed" => Ok(Self::Closed),
            "writer-conflict" => Ok(Self::WriterConflict),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for LoggingWriterStateV1 {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for LoggingWriterStateV1 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for LoggingWriterStateV1 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`MeshConfig`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
#[serde(transparent)]
pub struct MeshConfig(pub ::serde_json::Map<::std::string::String, ::serde_json::Value>);
impl ::std::ops::Deref for MeshConfig {
    type Target = ::serde_json::Map<::std::string::String, ::serde_json::Value>;
    fn deref(&self) -> &::serde_json::Map<::std::string::String, ::serde_json::Value> {
        &self.0
    }
}
impl ::std::convert::From<MeshConfig>
    for ::serde_json::Map<::std::string::String, ::serde_json::Value>
{
    fn from(value: MeshConfig) -> Self {
        value.0
    }
}
impl ::std::convert::From<::serde_json::Map<::std::string::String, ::serde_json::Value>>
    for MeshConfig
{
    fn from(value: ::serde_json::Map<::std::string::String, ::serde_json::Value>) -> Self {
        Self(value)
    }
}
#[doc = "`MeshEgressLoopbackAddress`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"pattern\": \"^(?:127\\\\.0\\\\.0\\\\.1|\\\\[::1\\\\]):(?:[1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5])$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct MeshEgressLoopbackAddress(::std::string::String);
impl ::std::ops::Deref for MeshEgressLoopbackAddress {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<MeshEgressLoopbackAddress> for ::std::string::String {
    fn from(value: MeshEgressLoopbackAddress) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for MeshEgressLoopbackAddress {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> = ::std::sync::LazyLock::new(
            || {
                :: regress :: Regex :: new ("^(?:127\\.0\\.0\\.1|\\[::1\\]):(?:[1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5])$") . unwrap ()
            },
        );
        if PATTERN.find(value).is_none() {
            return Err ("doesn't match pattern \"^(?:127\\.0\\.0\\.1|\\[::1\\]):(?:[1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5])$\"" . into ()) ;
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for MeshEgressLoopbackAddress {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for MeshEgressLoopbackAddress {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for MeshEgressLoopbackAddress {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for MeshEgressLoopbackAddress {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`MeshEgressProxy`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"address\","]
#[doc = "    \"credential\","]
#[doc = "    \"username\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"address\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshEgressLoopbackAddress\""]
#[doc = "    },"]
#[doc = "    \"credential\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"maxLength\": 1024,"]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"username\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"maxLength\": 255,"]
#[doc = "      \"minLength\": 1"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct MeshEgressProxy {
    pub address: MeshEgressLoopbackAddress,
    pub credential: MeshEgressProxyCredential,
    pub username: MeshEgressProxyUsername,
}
impl MeshEgressProxy {
    pub fn builder() -> builder::MeshEgressProxy {
        Default::default()
    }
}
#[doc = "`MeshEgressProxyCredential`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 1024,"]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct MeshEgressProxyCredential(::std::string::String);
impl ::std::ops::Deref for MeshEgressProxyCredential {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<MeshEgressProxyCredential> for ::std::string::String {
    fn from(value: MeshEgressProxyCredential) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for MeshEgressProxyCredential {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 1024usize {
            return Err("longer than 1024 characters".into());
        }
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for MeshEgressProxyCredential {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for MeshEgressProxyCredential {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for MeshEgressProxyCredential {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for MeshEgressProxyCredential {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`MeshEgressProxyUsername`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 255,"]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct MeshEgressProxyUsername(::std::string::String);
impl ::std::ops::Deref for MeshEgressProxyUsername {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<MeshEgressProxyUsername> for ::std::string::String {
    fn from(value: MeshEgressProxyUsername) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for MeshEgressProxyUsername {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 255usize {
            return Err("longer than 255 characters".into());
        }
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for MeshEgressProxyUsername {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for MeshEgressProxyUsername {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for MeshEgressProxyUsername {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for MeshEgressProxyUsername {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`MeshEgressRevision`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"integer\","]
#[doc = "  \"minimum\": 0.0"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
#[serde(transparent)]
pub struct MeshEgressRevision(pub u64);
impl ::std::ops::Deref for MeshEgressRevision {
    type Target = u64;
    fn deref(&self) -> &u64 {
        &self.0
    }
}
impl ::std::convert::From<MeshEgressRevision> for u64 {
    fn from(value: MeshEgressRevision) -> Self {
        value.0
    }
}
impl ::std::convert::From<u64> for MeshEgressRevision {
    fn from(value: u64) -> Self {
        Self(value)
    }
}
impl ::std::str::FromStr for MeshEgressRevision {
    type Err = <u64 as ::std::str::FromStr>::Err;
    fn from_str(value: &str) -> ::std::result::Result<Self, Self::Err> {
        Ok(Self(value.parse()?))
    }
}
impl ::std::convert::TryFrom<&str> for MeshEgressRevision {
    type Error = <u64 as ::std::str::FromStr>::Err;
    fn try_from(value: &str) -> ::std::result::Result<Self, Self::Error> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<String> for MeshEgressRevision {
    type Error = <u64 as ::std::str::FromStr>::Err;
    fn try_from(value: String) -> ::std::result::Result<Self, Self::Error> {
        value.parse()
    }
}
impl ::std::fmt::Display for MeshEgressRevision {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        self.0.fmt(f)
    }
}
#[doc = "`MeshEgressRoute`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"id\","]
#[doc = "    \"listen\","]
#[doc = "    \"target\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"id\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshEgressRouteId\""]
#[doc = "    },"]
#[doc = "    \"listen\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshEgressLoopbackAddress\""]
#[doc = "    },"]
#[doc = "    \"target\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshEgressTarget\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct MeshEgressRoute {
    pub id: MeshEgressRouteId,
    pub listen: MeshEgressLoopbackAddress,
    pub target: MeshEgressTarget,
}
impl MeshEgressRoute {
    pub fn builder() -> builder::MeshEgressRoute {
        Default::default()
    }
}
#[doc = "`MeshEgressRouteAddParams`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"id\","]
#[doc = "    \"target\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"id\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshEgressRouteId\""]
#[doc = "    },"]
#[doc = "    \"login\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"maxLength\": 256,"]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"target\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshEgressTarget\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct MeshEgressRouteAddParams {
    pub id: MeshEgressRouteId,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub login: ::std::option::Option<MeshEgressRouteAddParamsLogin>,
    pub target: MeshEgressTarget,
}
impl MeshEgressRouteAddParams {
    pub fn builder() -> builder::MeshEgressRouteAddParams {
        Default::default()
    }
}
#[doc = "`MeshEgressRouteAddParamsLogin`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 256,"]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct MeshEgressRouteAddParamsLogin(::std::string::String);
impl ::std::ops::Deref for MeshEgressRouteAddParamsLogin {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<MeshEgressRouteAddParamsLogin> for ::std::string::String {
    fn from(value: MeshEgressRouteAddParamsLogin) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for MeshEgressRouteAddParamsLogin {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 256usize {
            return Err("longer than 256 characters".into());
        }
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for MeshEgressRouteAddParamsLogin {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for MeshEgressRouteAddParamsLogin {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for MeshEgressRouteAddParamsLogin {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for MeshEgressRouteAddParamsLogin {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`MeshEgressRouteBound`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"bootId\","]
#[doc = "    \"id\","]
#[doc = "    \"listen\","]
#[doc = "    \"revision\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"bootId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"id\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshEgressRouteId\""]
#[doc = "    },"]
#[doc = "    \"listen\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshEgressLoopbackAddress\""]
#[doc = "    },"]
#[doc = "    \"revision\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshEgressRevision\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct MeshEgressRouteBound {
    #[serde(rename = "bootId")]
    pub boot_id: MeshEgressRouteBoundBootId,
    pub id: MeshEgressRouteId,
    pub listen: MeshEgressLoopbackAddress,
    pub revision: MeshEgressRevision,
}
impl MeshEgressRouteBound {
    pub fn builder() -> builder::MeshEgressRouteBound {
        Default::default()
    }
}
#[doc = "`MeshEgressRouteBoundBootId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct MeshEgressRouteBoundBootId(::std::string::String);
impl ::std::ops::Deref for MeshEgressRouteBoundBootId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<MeshEgressRouteBoundBootId> for ::std::string::String {
    fn from(value: MeshEgressRouteBoundBootId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for MeshEgressRouteBoundBootId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for MeshEgressRouteBoundBootId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for MeshEgressRouteBoundBootId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for MeshEgressRouteBoundBootId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for MeshEgressRouteBoundBootId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`MeshEgressRouteId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"pattern\": \"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct MeshEgressRouteId(::std::string::String);
impl ::std::ops::Deref for MeshEgressRouteId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<MeshEgressRouteId> for ::std::string::String {
    fn from(value: MeshEgressRouteId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for MeshEgressRouteId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| {
                ::regress::Regex::new("^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$").unwrap()
            });
        if PATTERN.find(value).is_none() {
            return Err("doesn't match pattern \"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$\"".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for MeshEgressRouteId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for MeshEgressRouteId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for MeshEgressRouteId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for MeshEgressRouteId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`MeshEgressRouteRef`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"id\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"id\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshEgressRouteId\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct MeshEgressRouteRef {
    pub id: MeshEgressRouteId,
}
impl MeshEgressRouteRef {
    pub fn builder() -> builder::MeshEgressRouteRef {
        Default::default()
    }
}
#[doc = "`MeshEgressRouteTable`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"bootId\","]
#[doc = "    \"revision\","]
#[doc = "    \"routes\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"bootId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"revision\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshEgressRevision\""]
#[doc = "    },"]
#[doc = "    \"routes\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/MeshEgressRoute\""]
#[doc = "      }"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct MeshEgressRouteTable {
    #[serde(rename = "bootId")]
    pub boot_id: MeshEgressRouteTableBootId,
    pub revision: MeshEgressRevision,
    pub routes: ::std::vec::Vec<MeshEgressRoute>,
}
impl MeshEgressRouteTable {
    pub fn builder() -> builder::MeshEgressRouteTable {
        Default::default()
    }
}
#[doc = "`MeshEgressRouteTableBootId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct MeshEgressRouteTableBootId(::std::string::String);
impl ::std::ops::Deref for MeshEgressRouteTableBootId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<MeshEgressRouteTableBootId> for ::std::string::String {
    fn from(value: MeshEgressRouteTableBootId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for MeshEgressRouteTableBootId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for MeshEgressRouteTableBootId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for MeshEgressRouteTableBootId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for MeshEgressRouteTableBootId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for MeshEgressRouteTableBootId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`MeshEgressTarget`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 259,"]
#[doc = "  \"pattern\": \"^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\\\\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*|\\\\[[0-9A-Fa-f:.]{2,45}\\\\]):(?:[1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5])$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct MeshEgressTarget(::std::string::String);
impl ::std::ops::Deref for MeshEgressTarget {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<MeshEgressTarget> for ::std::string::String {
    fn from(value: MeshEgressTarget) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for MeshEgressTarget {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 259usize {
            return Err("longer than 259 characters".into());
        }
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> = ::std::sync::LazyLock::new(
            || {
                :: regress :: Regex :: new ("^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*|\\[[0-9A-Fa-f:.]{2,45}\\]):(?:[1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5])$") . unwrap ()
            },
        );
        if PATTERN.find(value).is_none() {
            return Err ("doesn't match pattern \"^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*|\\[[0-9A-Fa-f:.]{2,45}\\]):(?:[1-9][0-9]{0,3}|[1-5][0-9]{4}|6[0-4][0-9]{3}|65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5])$\"" . into ()) ;
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for MeshEgressTarget {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for MeshEgressTarget {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for MeshEgressTarget {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for MeshEgressTarget {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`MeshFailure`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"sidecar_missing\","]
#[doc = "    \"bring_up_failed\","]
#[doc = "    \"sidecar_exited\","]
#[doc = "    \"logging_required\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum MeshFailure {
    #[serde(rename = "sidecar_missing")]
    SidecarMissing,
    #[serde(rename = "bring_up_failed")]
    BringUpFailed,
    #[serde(rename = "sidecar_exited")]
    SidecarExited,
    #[serde(rename = "logging_required")]
    LoggingRequired,
}
impl ::std::fmt::Display for MeshFailure {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::SidecarMissing => f.write_str("sidecar_missing"),
            Self::BringUpFailed => f.write_str("bring_up_failed"),
            Self::SidecarExited => f.write_str("sidecar_exited"),
            Self::LoggingRequired => f.write_str("logging_required"),
        }
    }
}
impl ::std::str::FromStr for MeshFailure {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "sidecar_missing" => Ok(Self::SidecarMissing),
            "bring_up_failed" => Ok(Self::BringUpFailed),
            "sidecar_exited" => Ok(Self::SidecarExited),
            "logging_required" => Ok(Self::LoggingRequired),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for MeshFailure {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for MeshFailure {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for MeshFailure {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`MeshLaneClass`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"reliable\","]
#[doc = "    \"lossy\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum MeshLaneClass {
    #[serde(rename = "reliable")]
    Reliable,
    #[serde(rename = "lossy")]
    Lossy,
}
impl ::std::fmt::Display for MeshLaneClass {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Reliable => f.write_str("reliable"),
            Self::Lossy => f.write_str("lossy"),
        }
    }
}
impl ::std::str::FromStr for MeshLaneClass {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "reliable" => Ok(Self::Reliable),
            "lossy" => Ok(Self::Lossy),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for MeshLaneClass {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for MeshLaneClass {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for MeshLaneClass {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`MeshLaneCloseRequest`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"laneId\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"laneId\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"reason\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct MeshLaneCloseRequest {
    #[serde(rename = "laneId")]
    pub lane_id: u64,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub reason: ::std::option::Option<::std::string::String>,
}
impl MeshLaneCloseRequest {
    pub fn builder() -> builder::MeshLaneCloseRequest {
        Default::default()
    }
}
#[doc = "`MeshLaneClosed`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"laneId\","]
#[doc = "    \"reason\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"inbound\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    },"]
#[doc = "    \"laneId\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"reason\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct MeshLaneClosed {
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub inbound: ::std::option::Option<bool>,
    #[serde(rename = "laneId")]
    pub lane_id: u64,
    pub reason: ::std::string::String,
}
impl MeshLaneClosed {
    pub fn builder() -> builder::MeshLaneClosed {
        Default::default()
    }
}
#[doc = "`MeshLaneOpenRequest`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"class\","]
#[doc = "    \"laneId\","]
#[doc = "    \"peer\","]
#[doc = "    \"protocol\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"class\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshLaneClass\""]
#[doc = "    },"]
#[doc = "    \"docId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"laneId\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"peer\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"protocol\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshLaneProtocol\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct MeshLaneOpenRequest {
    pub class: MeshLaneClass,
    #[serde(
        rename = "docId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub doc_id: ::std::option::Option<::std::string::String>,
    #[serde(rename = "laneId")]
    pub lane_id: u64,
    pub peer: ::std::string::String,
    pub protocol: MeshLaneProtocol,
}
impl MeshLaneOpenRequest {
    pub fn builder() -> builder::MeshLaneOpenRequest {
        Default::default()
    }
}
#[doc = "`MeshLanePeerOpened`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"class\","]
#[doc = "    \"inbound\","]
#[doc = "    \"laneId\","]
#[doc = "    \"peer\","]
#[doc = "    \"protocol\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"class\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshLaneClass\""]
#[doc = "    },"]
#[doc = "    \"docId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"inbound\": {"]
#[doc = "      \"type\": \"boolean\","]
#[doc = "      \"const\": true"]
#[doc = "    },"]
#[doc = "    \"laneId\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"peer\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"protocol\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshLaneProtocol\""]
#[doc = "    },"]
#[doc = "    \"whois\": {"]
#[doc = "      \"$ref\": \"#/definitions/WhoIsIdentity\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct MeshLanePeerOpened {
    pub class: MeshLaneClass,
    #[serde(
        rename = "docId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub doc_id: ::std::option::Option<::std::string::String>,
    pub inbound: bool,
    #[serde(rename = "laneId")]
    pub lane_id: u64,
    pub peer: ::std::string::String,
    pub protocol: MeshLaneProtocol,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub whois: ::std::option::Option<WhoIsIdentity>,
}
impl MeshLanePeerOpened {
    pub fn builder() -> builder::MeshLanePeerOpened {
        Default::default()
    }
}
#[doc = "`MeshLaneProtocol`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"doc-sync\","]
#[doc = "    \"presence\","]
#[doc = "    \"mcp\","]
#[doc = "    \"drive\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum MeshLaneProtocol {
    #[serde(rename = "doc-sync")]
    DocSync,
    #[serde(rename = "presence")]
    Presence,
    #[serde(rename = "mcp")]
    Mcp,
    #[serde(rename = "drive")]
    Drive,
}
impl ::std::fmt::Display for MeshLaneProtocol {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::DocSync => f.write_str("doc-sync"),
            Self::Presence => f.write_str("presence"),
            Self::Mcp => f.write_str("mcp"),
            Self::Drive => f.write_str("drive"),
        }
    }
}
impl ::std::str::FromStr for MeshLaneProtocol {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "doc-sync" => Ok(Self::DocSync),
            "presence" => Ok(Self::Presence),
            "mcp" => Ok(Self::Mcp),
            "drive" => Ok(Self::Drive),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for MeshLaneProtocol {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for MeshLaneProtocol {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for MeshLaneProtocol {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`MeshMode`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"capture\","]
#[doc = "    \"linked\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum MeshMode {
    #[serde(rename = "capture")]
    Capture,
    #[serde(rename = "linked")]
    Linked,
}
impl ::std::fmt::Display for MeshMode {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Capture => f.write_str("capture"),
            Self::Linked => f.write_str("linked"),
        }
    }
}
impl ::std::str::FromStr for MeshMode {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "capture" => Ok(Self::Capture),
            "linked" => Ok(Self::Linked),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for MeshMode {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for MeshMode {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for MeshMode {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`MeshNotUpDetails`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"service\","]
#[doc = "    \"state\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"adminUrl\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"authUrl\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"failure\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshFailure\""]
#[doc = "    },"]
#[doc = "    \"keyExpiresAt\": {"]
#[doc = "      \"type\": \"integer\""]
#[doc = "    },"]
#[doc = "    \"keyExpiryDisabled\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    },"]
#[doc = "    \"machineName\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"mode\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshMode\""]
#[doc = "    },"]
#[doc = "    \"needsApproval\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    },"]
#[doc = "    \"service\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"state\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct MeshNotUpDetails {
    #[serde(
        rename = "adminUrl",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub admin_url: ::std::option::Option<::std::string::String>,
    #[serde(
        rename = "authUrl",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub auth_url: ::std::option::Option<::std::string::String>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub failure: ::std::option::Option<MeshFailure>,
    #[serde(
        rename = "keyExpiresAt",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub key_expires_at: ::std::option::Option<i64>,
    #[serde(
        rename = "keyExpiryDisabled",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub key_expiry_disabled: ::std::option::Option<bool>,
    #[serde(
        rename = "machineName",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub machine_name: ::std::option::Option<::std::string::String>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub mode: ::std::option::Option<MeshMode>,
    #[serde(
        rename = "needsApproval",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub needs_approval: ::std::option::Option<bool>,
    pub service: ::std::string::String,
    pub state: ::std::string::String,
}
impl MeshNotUpDetails {
    pub fn builder() -> builder::MeshNotUpDetails {
        Default::default()
    }
}
#[doc = "`MeshRetireResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"archivedTo\","]
#[doc = "    \"retired\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"archivedTo\": {"]
#[doc = "      \"type\": ["]
#[doc = "        \"string\","]
#[doc = "        \"null\""]
#[doc = "      ]"]
#[doc = "    },"]
#[doc = "    \"retired\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    },"]
#[doc = "    \"signedOut\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct MeshRetireResult {
    #[serde(rename = "archivedTo")]
    pub archived_to: ::std::option::Option<::std::string::String>,
    pub retired: bool,
    #[serde(
        rename = "signedOut",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub signed_out: ::std::option::Option<bool>,
}
impl MeshRetireResult {
    pub fn builder() -> builder::MeshRetireResult {
        Default::default()
    }
}
#[doc = "`MeshSelfIdentity`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"deviceId\","]
#[doc = "    \"loginAllow\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"adminUrl\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"clientLogUpload\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    },"]
#[doc = "    \"deviceId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"deviceName\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"dnsName\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"ip\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"keyExpiresAt\": {"]
#[doc = "      \"type\": \"integer\""]
#[doc = "    },"]
#[doc = "    \"keyExpiryDisabled\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    },"]
#[doc = "    \"login\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"loginAllow\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"type\": \"string\""]
#[doc = "      }"]
#[doc = "    },"]
#[doc = "    \"machineName\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"mode\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshMode\""]
#[doc = "    },"]
#[doc = "    \"needsLogin\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    },"]
#[doc = "    \"needsSignature\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    },"]
#[doc = "    \"tailscaleId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"tailscaleVersion\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct MeshSelfIdentity {
    #[serde(
        rename = "adminUrl",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub admin_url: ::std::option::Option<::std::string::String>,
    #[serde(
        rename = "clientLogUpload",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub client_log_upload: ::std::option::Option<bool>,
    #[serde(rename = "deviceId")]
    pub device_id: ::std::string::String,
    #[serde(
        rename = "deviceName",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub device_name: ::std::option::Option<::std::string::String>,
    #[serde(
        rename = "dnsName",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub dns_name: ::std::option::Option<::std::string::String>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub ip: ::std::option::Option<::std::string::String>,
    #[serde(
        rename = "keyExpiresAt",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub key_expires_at: ::std::option::Option<i64>,
    #[serde(
        rename = "keyExpiryDisabled",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub key_expiry_disabled: ::std::option::Option<bool>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub login: ::std::option::Option<::std::string::String>,
    #[serde(rename = "loginAllow")]
    pub login_allow: ::std::vec::Vec<::std::string::String>,
    #[serde(
        rename = "machineName",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub machine_name: ::std::option::Option<::std::string::String>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub mode: ::std::option::Option<MeshMode>,
    #[serde(
        rename = "needsLogin",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub needs_login: ::std::option::Option<bool>,
    #[serde(
        rename = "needsSignature",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub needs_signature: ::std::option::Option<bool>,
    #[serde(
        rename = "tailscaleId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub tailscale_id: ::std::option::Option<::std::string::String>,
    #[serde(
        rename = "tailscaleVersion",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub tailscale_version: ::std::option::Option<::std::string::String>,
}
impl MeshSelfIdentity {
    pub fn builder() -> builder::MeshSelfIdentity {
        Default::default()
    }
}
#[doc = "`MeshStartParams`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"mode\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"authKey\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"clientLogUpload\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    },"]
#[doc = "    \"login\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"mode\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshMode\""]
#[doc = "    },"]
#[doc = "    \"renew\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct MeshStartParams {
    #[serde(
        rename = "authKey",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub auth_key: ::std::option::Option<MeshStartParamsAuthKey>,
    #[serde(
        rename = "clientLogUpload",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub client_log_upload: ::std::option::Option<bool>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub login: ::std::option::Option<MeshStartParamsLogin>,
    pub mode: MeshMode,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub renew: ::std::option::Option<bool>,
}
impl MeshStartParams {
    pub fn builder() -> builder::MeshStartParams {
        Default::default()
    }
}
#[doc = "`MeshStartParamsAuthKey`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct MeshStartParamsAuthKey(::std::string::String);
impl ::std::ops::Deref for MeshStartParamsAuthKey {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<MeshStartParamsAuthKey> for ::std::string::String {
    fn from(value: MeshStartParamsAuthKey) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for MeshStartParamsAuthKey {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for MeshStartParamsAuthKey {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for MeshStartParamsAuthKey {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for MeshStartParamsAuthKey {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for MeshStartParamsAuthKey {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`MeshStartParamsLogin`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct MeshStartParamsLogin(::std::string::String);
impl ::std::ops::Deref for MeshStartParamsLogin {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<MeshStartParamsLogin> for ::std::string::String {
    fn from(value: MeshStartParamsLogin) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for MeshStartParamsLogin {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for MeshStartParamsLogin {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for MeshStartParamsLogin {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for MeshStartParamsLogin {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for MeshStartParamsLogin {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`MeshStartResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"mode\","]
#[doc = "    \"started\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"mode\": {"]
#[doc = "      \"$ref\": \"#/definitions/MeshMode\""]
#[doc = "    },"]
#[doc = "    \"started\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct MeshStartResult {
    pub mode: MeshMode,
    pub started: bool,
}
impl MeshStartResult {
    pub fn builder() -> builder::MeshStartResult {
        Default::default()
    }
}
#[doc = "`MeshStopResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"stopped\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"stopped\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct MeshStopResult {
    pub stopped: bool,
}
impl MeshStopResult {
    pub fn builder() -> builder::MeshStopResult {
        Default::default()
    }
}
#[doc = "`NativeBootstrap`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"pairing\","]
#[doc = "    \"v\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"pairing\": {"]
#[doc = "      \"$ref\": \"#/definitions/CustodySecret\""]
#[doc = "    },"]
#[doc = "    \"v\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"maximum\": 1.0,"]
#[doc = "      \"minimum\": 1.0"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeBootstrap {
    pub pairing: CustodySecret,
    pub v: ::std::num::NonZeroU64,
}
impl NativeBootstrap {
    pub fn builder() -> builder::NativeBootstrap {
        Default::default()
    }
}
#[doc = "`NativeDetachParams`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
#[serde(transparent)]
pub struct NativeDetachParams(pub ::serde_json::Map<::std::string::String, ::serde_json::Value>);
impl ::std::ops::Deref for NativeDetachParams {
    type Target = ::serde_json::Map<::std::string::String, ::serde_json::Value>;
    fn deref(&self) -> &::serde_json::Map<::std::string::String, ::serde_json::Value> {
        &self.0
    }
}
impl ::std::convert::From<NativeDetachParams>
    for ::serde_json::Map<::std::string::String, ::serde_json::Value>
{
    fn from(value: NativeDetachParams) -> Self {
        value.0
    }
}
impl ::std::convert::From<::serde_json::Map<::std::string::String, ::serde_json::Value>>
    for NativeDetachParams
{
    fn from(value: ::serde_json::Map<::std::string::String, ::serde_json::Value>) -> Self {
        Self(value)
    }
}
#[doc = "`NativeDetachResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"noted\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"noted\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeDetachResult {
    pub noted: bool,
}
impl NativeDetachResult {
    pub fn builder() -> builder::NativeDetachResult {
        Default::default()
    }
}
#[doc = "`NativeDoorCaller`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"pid\","]
#[doc = "    \"startedAtMs\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"pid\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"exclusiveMinimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"startedAtMs\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeDoorCaller {
    pub pid: ::std::num::NonZeroU64,
    #[serde(rename = "startedAtMs")]
    pub started_at_ms: u64,
}
impl NativeDoorCaller {
    pub fn builder() -> builder::NativeDoorCaller {
        Default::default()
    }
}
#[doc = "`NativeDoorCloseParams`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"connId\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"connId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"reason\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeDoorCloseParams {
    #[serde(rename = "connId")]
    pub conn_id: NativeDoorCloseParamsConnId,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub reason: ::std::option::Option<::std::string::String>,
}
impl NativeDoorCloseParams {
    pub fn builder() -> builder::NativeDoorCloseParams {
        Default::default()
    }
}
#[doc = "`NativeDoorCloseParamsConnId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct NativeDoorCloseParamsConnId(::std::string::String);
impl ::std::ops::Deref for NativeDoorCloseParamsConnId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<NativeDoorCloseParamsConnId> for ::std::string::String {
    fn from(value: NativeDoorCloseParamsConnId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for NativeDoorCloseParamsConnId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for NativeDoorCloseParamsConnId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeDoorCloseParamsConnId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeDoorCloseParamsConnId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for NativeDoorCloseParamsConnId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`NativeDoorCloseResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"closed\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"closed\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeDoorCloseResult {
    pub closed: bool,
}
impl NativeDoorCloseResult {
    pub fn builder() -> builder::NativeDoorCloseResult {
        Default::default()
    }
}
#[doc = "`NativeDoorClosed`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"connId\","]
#[doc = "    \"reason\","]
#[doc = "    \"state\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"connId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"reason\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"state\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"const\": \"closed\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeDoorClosed {
    #[serde(rename = "connId")]
    pub conn_id: NativeDoorClosedConnId,
    pub reason: ::std::string::String,
    pub state: ::std::string::String,
}
impl NativeDoorClosed {
    pub fn builder() -> builder::NativeDoorClosed {
        Default::default()
    }
}
#[doc = "`NativeDoorClosedConnId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct NativeDoorClosedConnId(::std::string::String);
impl ::std::ops::Deref for NativeDoorClosedConnId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<NativeDoorClosedConnId> for ::std::string::String {
    fn from(value: NativeDoorClosedConnId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for NativeDoorClosedConnId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for NativeDoorClosedConnId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeDoorClosedConnId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeDoorClosedConnId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for NativeDoorClosedConnId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`NativeDoorInfoResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"args\","]
#[doc = "    \"command\","]
#[doc = "    \"endpoint\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"args\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"type\": \"string\""]
#[doc = "      }"]
#[doc = "    },"]
#[doc = "    \"command\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"endpoint\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeDoorInfoResult {
    pub args: ::std::vec::Vec<::std::string::String>,
    pub command: NativeDoorInfoResultCommand,
    pub endpoint: NativeDoorInfoResultEndpoint,
}
impl NativeDoorInfoResult {
    pub fn builder() -> builder::NativeDoorInfoResult {
        Default::default()
    }
}
#[doc = "`NativeDoorInfoResultCommand`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct NativeDoorInfoResultCommand(::std::string::String);
impl ::std::ops::Deref for NativeDoorInfoResultCommand {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<NativeDoorInfoResultCommand> for ::std::string::String {
    fn from(value: NativeDoorInfoResultCommand) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for NativeDoorInfoResultCommand {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for NativeDoorInfoResultCommand {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeDoorInfoResultCommand {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeDoorInfoResultCommand {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for NativeDoorInfoResultCommand {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`NativeDoorInfoResultEndpoint`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct NativeDoorInfoResultEndpoint(::std::string::String);
impl ::std::ops::Deref for NativeDoorInfoResultEndpoint {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<NativeDoorInfoResultEndpoint> for ::std::string::String {
    fn from(value: NativeDoorInfoResultEndpoint) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for NativeDoorInfoResultEndpoint {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for NativeDoorInfoResultEndpoint {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeDoorInfoResultEndpoint {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeDoorInfoResultEndpoint {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for NativeDoorInfoResultEndpoint {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`NativeDoorOpen`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"caller\","]
#[doc = "    \"connId\","]
#[doc = "    \"laneId\","]
#[doc = "    \"state\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"caller\": {"]
#[doc = "      \"$ref\": \"#/definitions/NativeDoorCaller\""]
#[doc = "    },"]
#[doc = "    \"connId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"laneId\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"pane\": {"]
#[doc = "      \"$ref\": \"#/definitions/NativeDoorPane\""]
#[doc = "    },"]
#[doc = "    \"root\": {"]
#[doc = "      \"$ref\": \"#/definitions/NativeDoorRoot\""]
#[doc = "    },"]
#[doc = "    \"state\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"const\": \"open\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeDoorOpen {
    pub caller: NativeDoorCaller,
    #[serde(rename = "connId")]
    pub conn_id: NativeDoorOpenConnId,
    #[serde(rename = "laneId")]
    pub lane_id: u64,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub pane: ::std::option::Option<NativeDoorPane>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub root: ::std::option::Option<NativeDoorRoot>,
    pub state: ::std::string::String,
}
impl NativeDoorOpen {
    pub fn builder() -> builder::NativeDoorOpen {
        Default::default()
    }
}
#[doc = "`NativeDoorOpenConnId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct NativeDoorOpenConnId(::std::string::String);
impl ::std::ops::Deref for NativeDoorOpenConnId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<NativeDoorOpenConnId> for ::std::string::String {
    fn from(value: NativeDoorOpenConnId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for NativeDoorOpenConnId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for NativeDoorOpenConnId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeDoorOpenConnId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeDoorOpenConnId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for NativeDoorOpenConnId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`NativeDoorPane`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"depth\","]
#[doc = "    \"terminalSessionId\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"depth\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"terminalSessionId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeDoorPane {
    pub depth: u64,
    #[serde(rename = "terminalSessionId")]
    pub terminal_session_id: NativeDoorPaneTerminalSessionId,
}
impl NativeDoorPane {
    pub fn builder() -> builder::NativeDoorPane {
        Default::default()
    }
}
#[doc = "`NativeDoorPaneTerminalSessionId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct NativeDoorPaneTerminalSessionId(::std::string::String);
impl ::std::ops::Deref for NativeDoorPaneTerminalSessionId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<NativeDoorPaneTerminalSessionId> for ::std::string::String {
    fn from(value: NativeDoorPaneTerminalSessionId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for NativeDoorPaneTerminalSessionId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for NativeDoorPaneTerminalSessionId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeDoorPaneTerminalSessionId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeDoorPaneTerminalSessionId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for NativeDoorPaneTerminalSessionId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`NativeDoorRoot`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"depth\","]
#[doc = "    \"rootId\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"depth\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"rootId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeDoorRoot {
    pub depth: u64,
    #[serde(rename = "rootId")]
    pub root_id: NativeDoorRootRootId,
}
impl NativeDoorRoot {
    pub fn builder() -> builder::NativeDoorRoot {
        Default::default()
    }
}
#[doc = "`NativeDoorRootRootId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct NativeDoorRootRootId(::std::string::String);
impl ::std::ops::Deref for NativeDoorRootRootId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<NativeDoorRootRootId> for ::std::string::String {
    fn from(value: NativeDoorRootRootId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for NativeDoorRootRootId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for NativeDoorRootRootId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeDoorRootRootId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeDoorRootRootId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for NativeDoorRootRootId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`NativeDoorRootsClearParams`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"rootId\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"rootId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeDoorRootsClearParams {
    #[serde(rename = "rootId")]
    pub root_id: NativeDoorRootsClearParamsRootId,
}
impl NativeDoorRootsClearParams {
    pub fn builder() -> builder::NativeDoorRootsClearParams {
        Default::default()
    }
}
#[doc = "`NativeDoorRootsClearParamsRootId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct NativeDoorRootsClearParamsRootId(::std::string::String);
impl ::std::ops::Deref for NativeDoorRootsClearParamsRootId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<NativeDoorRootsClearParamsRootId> for ::std::string::String {
    fn from(value: NativeDoorRootsClearParamsRootId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for NativeDoorRootsClearParamsRootId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for NativeDoorRootsClearParamsRootId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeDoorRootsClearParamsRootId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeDoorRootsClearParamsRootId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for NativeDoorRootsClearParamsRootId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`NativeDoorRootsClearResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"cleared\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"cleared\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeDoorRootsClearResult {
    pub cleared: bool,
}
impl NativeDoorRootsClearResult {
    pub fn builder() -> builder::NativeDoorRootsClearResult {
        Default::default()
    }
}
#[doc = "`NativeDoorRootsSetParams`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"pid\","]
#[doc = "    \"rootId\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"pid\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"exclusiveMinimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"rootId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeDoorRootsSetParams {
    pub pid: ::std::num::NonZeroU64,
    #[serde(rename = "rootId")]
    pub root_id: NativeDoorRootsSetParamsRootId,
}
impl NativeDoorRootsSetParams {
    pub fn builder() -> builder::NativeDoorRootsSetParams {
        Default::default()
    }
}
#[doc = "`NativeDoorRootsSetParamsRootId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct NativeDoorRootsSetParamsRootId(::std::string::String);
impl ::std::ops::Deref for NativeDoorRootsSetParamsRootId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<NativeDoorRootsSetParamsRootId> for ::std::string::String {
    fn from(value: NativeDoorRootsSetParamsRootId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for NativeDoorRootsSetParamsRootId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for NativeDoorRootsSetParamsRootId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeDoorRootsSetParamsRootId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeDoorRootsSetParamsRootId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for NativeDoorRootsSetParamsRootId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`NativeDoorRootsSetResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"startedAtMs\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"startedAtMs\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeDoorRootsSetResult {
    #[serde(rename = "startedAtMs")]
    pub started_at_ms: u64,
}
impl NativeDoorRootsSetResult {
    pub fn builder() -> builder::NativeDoorRootsSetResult {
        Default::default()
    }
}
#[doc = "`NativeDoorSnapshot`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"doors\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"doors\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/NativeDoorOpen\""]
#[doc = "      }"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeDoorSnapshot {
    pub doors: ::std::vec::Vec<NativeDoorOpen>,
}
impl NativeDoorSnapshot {
    pub fn builder() -> builder::NativeDoorSnapshot {
        Default::default()
    }
}
#[doc = "`NativeDoorSubscribeResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"snapshot\","]
#[doc = "    \"subId\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"snapshot\": {"]
#[doc = "      \"$ref\": \"#/definitions/NativeDoorSnapshot\""]
#[doc = "    },"]
#[doc = "    \"subId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeDoorSubscribeResult {
    pub snapshot: NativeDoorSnapshot,
    #[serde(rename = "subId")]
    pub sub_id: ::std::string::String,
}
impl NativeDoorSubscribeResult {
    pub fn builder() -> builder::NativeDoorSubscribeResult {
        Default::default()
    }
}
#[doc = "`NativeFileTransferDelta`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"anyOf\": ["]
#[doc = "    {"]
#[doc = "      \"type\": \"object\","]
#[doc = "      \"required\": ["]
#[doc = "        \"bytes\","]
#[doc = "        \"kind\","]
#[doc = "        \"total\","]
#[doc = "        \"transferId\""]
#[doc = "      ],"]
#[doc = "      \"properties\": {"]
#[doc = "        \"bytes\": {"]
#[doc = "          \"type\": \"integer\","]
#[doc = "          \"minimum\": 0.0"]
#[doc = "        },"]
#[doc = "        \"kind\": {"]
#[doc = "          \"type\": \"string\","]
#[doc = "          \"const\": \"progress\""]
#[doc = "        },"]
#[doc = "        \"total\": {"]
#[doc = "          \"type\": \"integer\","]
#[doc = "          \"minimum\": 0.0"]
#[doc = "        },"]
#[doc = "        \"transferId\": {"]
#[doc = "          \"$ref\": \"#/definitions/FileTransferId\""]
#[doc = "        }"]
#[doc = "      },"]
#[doc = "      \"additionalProperties\": true"]
#[doc = "    },"]
#[doc = "    {"]
#[doc = "      \"type\": \"object\","]
#[doc = "      \"required\": ["]
#[doc = "        \"bytes\","]
#[doc = "        \"digest\","]
#[doc = "        \"incoming\","]
#[doc = "        \"kind\","]
#[doc = "        \"sha256\","]
#[doc = "        \"transferId\""]
#[doc = "      ],"]
#[doc = "      \"properties\": {"]
#[doc = "        \"bytes\": {"]
#[doc = "          \"type\": \"integer\","]
#[doc = "          \"minimum\": 0.0"]
#[doc = "        },"]
#[doc = "        \"digest\": {"]
#[doc = "          \"$ref\": \"#/definitions/Blake3Hex\""]
#[doc = "        },"]
#[doc = "        \"incoming\": {"]
#[doc = "          \"$ref\": \"#/definitions/FileTransferLanded\""]
#[doc = "        },"]
#[doc = "        \"kind\": {"]
#[doc = "          \"type\": \"string\","]
#[doc = "          \"const\": \"completed\""]
#[doc = "        },"]
#[doc = "        \"sha256\": {"]
#[doc = "          \"type\": \"string\","]
#[doc = "          \"pattern\": \"^[0-9a-f]{64}$\""]
#[doc = "        },"]
#[doc = "        \"transferId\": {"]
#[doc = "          \"$ref\": \"#/definitions/FileTransferId\""]
#[doc = "        }"]
#[doc = "      },"]
#[doc = "      \"additionalProperties\": true"]
#[doc = "    },"]
#[doc = "    {"]
#[doc = "      \"type\": \"object\","]
#[doc = "      \"required\": ["]
#[doc = "        \"kind\","]
#[doc = "        \"message\","]
#[doc = "        \"reason\","]
#[doc = "        \"transferId\""]
#[doc = "      ],"]
#[doc = "      \"properties\": {"]
#[doc = "        \"kind\": {"]
#[doc = "          \"type\": \"string\","]
#[doc = "          \"const\": \"failed\""]
#[doc = "        },"]
#[doc = "        \"message\": {"]
#[doc = "          \"type\": \"string\""]
#[doc = "        },"]
#[doc = "        \"reason\": {"]
#[doc = "          \"type\": \"string\""]
#[doc = "        },"]
#[doc = "        \"transferId\": {"]
#[doc = "          \"$ref\": \"#/definitions/FileTransferId\""]
#[doc = "        }"]
#[doc = "      },"]
#[doc = "      \"additionalProperties\": true"]
#[doc = "    }"]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
#[serde(untagged)]
pub enum NativeFileTransferDelta {
    Variant0 {
        bytes: u64,
        kind: ::std::string::String,
        total: u64,
        #[serde(rename = "transferId")]
        transfer_id: FileTransferId,
    },
    Variant1 {
        bytes: u64,
        digest: Blake3Hex,
        incoming: FileTransferLanded,
        kind: ::std::string::String,
        sha256: NativeFileTransferDeltaVariant1Sha256,
        #[serde(rename = "transferId")]
        transfer_id: FileTransferId,
    },
    Variant2 {
        kind: ::std::string::String,
        message: ::std::string::String,
        reason: ::std::string::String,
        #[serde(rename = "transferId")]
        transfer_id: FileTransferId,
    },
}
#[doc = "`NativeFileTransferDeltaVariant1Sha256`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"pattern\": \"^[0-9a-f]{64}$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct NativeFileTransferDeltaVariant1Sha256(::std::string::String);
impl ::std::ops::Deref for NativeFileTransferDeltaVariant1Sha256 {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<NativeFileTransferDeltaVariant1Sha256> for ::std::string::String {
    fn from(value: NativeFileTransferDeltaVariant1Sha256) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for NativeFileTransferDeltaVariant1Sha256 {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| ::regress::Regex::new("^[0-9a-f]{64}$").unwrap());
        if PATTERN.find(value).is_none() {
            return Err("doesn't match pattern \"^[0-9a-f]{64}$\"".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for NativeFileTransferDeltaVariant1Sha256 {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeFileTransferDeltaVariant1Sha256 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeFileTransferDeltaVariant1Sha256 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for NativeFileTransferDeltaVariant1Sha256 {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`NativeFileTransferPullParams`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"digest\","]
#[doc = "    \"path\","]
#[doc = "    \"peer\","]
#[doc = "    \"root\","]
#[doc = "    \"transferId\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"digest\": {"]
#[doc = "      \"$ref\": \"#/definitions/Blake3Hex\""]
#[doc = "    },"]
#[doc = "    \"path\": {"]
#[doc = "      \"$ref\": \"#/definitions/FileTransferPath\""]
#[doc = "    },"]
#[doc = "    \"peer\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"root\": {"]
#[doc = "      \"$ref\": \"#/definitions/FileTransferRootName\""]
#[doc = "    },"]
#[doc = "    \"transferId\": {"]
#[doc = "      \"$ref\": \"#/definitions/FileTransferId\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeFileTransferPullParams {
    pub digest: Blake3Hex,
    pub path: FileTransferPath,
    pub peer: ::std::string::String,
    pub root: FileTransferRootName,
    #[serde(rename = "transferId")]
    pub transfer_id: FileTransferId,
}
impl NativeFileTransferPullParams {
    pub fn builder() -> builder::NativeFileTransferPullParams {
        Default::default()
    }
}
#[doc = "`NativeFileTransferPullResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"transferId\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"transferId\": {"]
#[doc = "      \"$ref\": \"#/definitions/FileTransferId\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeFileTransferPullResult {
    #[serde(rename = "transferId")]
    pub transfer_id: FileTransferId,
}
impl NativeFileTransferPullResult {
    pub fn builder() -> builder::NativeFileTransferPullResult {
        Default::default()
    }
}
#[doc = "`NativeFileTransferRoot`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"name\","]
#[doc = "    \"registered\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"name\": {"]
#[doc = "      \"$ref\": \"#/definitions/FileTransferRootName\""]
#[doc = "    },"]
#[doc = "    \"reason\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"registered\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeFileTransferRoot {
    pub name: FileTransferRootName,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub reason: ::std::option::Option<::std::string::String>,
    pub registered: bool,
}
impl NativeFileTransferRoot {
    pub fn builder() -> builder::NativeFileTransferRoot {
        Default::default()
    }
}
#[doc = "`NativeFileTransferRootsParams`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"roots\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"roots\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/FileTransferRootName\""]
#[doc = "      }"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeFileTransferRootsParams {
    pub roots: ::std::vec::Vec<FileTransferRootName>,
}
impl NativeFileTransferRootsParams {
    pub fn builder() -> builder::NativeFileTransferRootsParams {
        Default::default()
    }
}
#[doc = "`NativeFileTransferRootsResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"roots\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"roots\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/NativeFileTransferRoot\""]
#[doc = "      }"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeFileTransferRootsResult {
    pub roots: ::std::vec::Vec<NativeFileTransferRoot>,
}
impl NativeFileTransferRootsResult {
    pub fn builder() -> builder::NativeFileTransferRootsResult {
        Default::default()
    }
}
#[doc = "`NativeFileTransferRow`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"bytes\","]
#[doc = "    \"digest\","]
#[doc = "    \"peer\","]
#[doc = "    \"root\","]
#[doc = "    \"transferId\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"bytes\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"digest\": {"]
#[doc = "      \"$ref\": \"#/definitions/Blake3Hex\""]
#[doc = "    },"]
#[doc = "    \"peer\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"root\": {"]
#[doc = "      \"$ref\": \"#/definitions/FileTransferRootName\""]
#[doc = "    },"]
#[doc = "    \"total\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"transferId\": {"]
#[doc = "      \"$ref\": \"#/definitions/FileTransferId\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeFileTransferRow {
    pub bytes: u64,
    pub digest: Blake3Hex,
    pub peer: ::std::string::String,
    pub root: FileTransferRootName,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub total: ::std::option::Option<u64>,
    #[serde(rename = "transferId")]
    pub transfer_id: FileTransferId,
}
impl NativeFileTransferRow {
    pub fn builder() -> builder::NativeFileTransferRow {
        Default::default()
    }
}
#[doc = "`NativeFileTransferSnapshot`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"transfers\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"transfers\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/NativeFileTransferRow\""]
#[doc = "      }"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeFileTransferSnapshot {
    pub transfers: ::std::vec::Vec<NativeFileTransferRow>,
}
impl NativeFileTransferSnapshot {
    pub fn builder() -> builder::NativeFileTransferSnapshot {
        Default::default()
    }
}
#[doc = "`NativeHealth`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"bootId\","]
#[doc = "    \"state\","]
#[doc = "    \"units\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"bootId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"state\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"enum\": ["]
#[doc = "        \"starting\","]
#[doc = "        \"up\","]
#[doc = "        \"degraded\""]
#[doc = "      ]"]
#[doc = "    },"]
#[doc = "    \"units\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/UnitHealth\""]
#[doc = "      }"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeHealth {
    #[serde(rename = "bootId")]
    pub boot_id: ::std::string::String,
    pub state: NativeHealthState,
    pub units: ::std::vec::Vec<UnitHealth>,
}
impl NativeHealth {
    pub fn builder() -> builder::NativeHealth {
        Default::default()
    }
}
#[doc = "`NativeHealthState`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"starting\","]
#[doc = "    \"up\","]
#[doc = "    \"degraded\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum NativeHealthState {
    #[serde(rename = "starting")]
    Starting,
    #[serde(rename = "up")]
    Up,
    #[serde(rename = "degraded")]
    Degraded,
}
impl ::std::fmt::Display for NativeHealthState {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Starting => f.write_str("starting"),
            Self::Up => f.write_str("up"),
            Self::Degraded => f.write_str("degraded"),
        }
    }
}
impl ::std::str::FromStr for NativeHealthState {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "starting" => Ok(Self::Starting),
            "up" => Ok(Self::Up),
            "degraded" => Ok(Self::Degraded),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for NativeHealthState {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeHealthState {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeHealthState {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`NativeLastExit`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"planned\","]
#[doc = "    \"unplanned\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum NativeLastExit {
    #[serde(rename = "planned")]
    Planned,
    #[serde(rename = "unplanned")]
    Unplanned,
}
impl ::std::fmt::Display for NativeLastExit {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Planned => f.write_str("planned"),
            Self::Unplanned => f.write_str("unplanned"),
        }
    }
}
impl ::std::str::FromStr for NativeLastExit {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "planned" => Ok(Self::Planned),
            "unplanned" => Ok(Self::Unplanned),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for NativeLastExit {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeLastExit {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeLastExit {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`NativeLastManager`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"at\","]
#[doc = "    \"planned\","]
#[doc = "    \"sessions\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"at\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"planned\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    },"]
#[doc = "    \"sessions\": {"]
#[doc = "      \"anyOf\": ["]
#[doc = "        {"]
#[doc = "          \"type\": \"integer\","]
#[doc = "          \"minimum\": 0.0"]
#[doc = "        },"]
#[doc = "        {"]
#[doc = "          \"type\": \"null\""]
#[doc = "        }"]
#[doc = "      ]"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeLastManager {
    pub at: u64,
    pub planned: bool,
    pub sessions: ::std::option::Option<u64>,
}
impl NativeLastManager {
    pub fn builder() -> builder::NativeLastManager {
        Default::default()
    }
}
#[doc = "`NativeMarksSetParams`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"name\","]
#[doc = "    \"value\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"name\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"pattern\": \"^[a-z][a-z0-9.:-]{0,63}$\""]
#[doc = "    },"]
#[doc = "    \"value\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeMarksSetParams {
    pub name: NativeMarksSetParamsName,
    pub value: u64,
}
impl NativeMarksSetParams {
    pub fn builder() -> builder::NativeMarksSetParams {
        Default::default()
    }
}
#[doc = "`NativeMarksSetParamsName`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"pattern\": \"^[a-z][a-z0-9.:-]{0,63}$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct NativeMarksSetParamsName(::std::string::String);
impl ::std::ops::Deref for NativeMarksSetParamsName {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<NativeMarksSetParamsName> for ::std::string::String {
    fn from(value: NativeMarksSetParamsName) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for NativeMarksSetParamsName {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| {
                ::regress::Regex::new("^[a-z][a-z0-9.:-]{0,63}$").unwrap()
            });
        if PATTERN.find(value).is_none() {
            return Err("doesn't match pattern \"^[a-z][a-z0-9.:-]{0,63}$\"".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for NativeMarksSetParamsName {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeMarksSetParamsName {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeMarksSetParamsName {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for NativeMarksSetParamsName {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`NativeMarksSetResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"value\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"value\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeMarksSetResult {
    pub value: u64,
}
impl NativeMarksSetResult {
    pub fn builder() -> builder::NativeMarksSetResult {
        Default::default()
    }
}
#[doc = "`NativeMeshFunnelState`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"ready\","]
#[doc = "    \"needsHttps\","]
#[doc = "    \"needsGrant\","]
#[doc = "    \"unavailable\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum NativeMeshFunnelState {
    #[serde(rename = "ready")]
    Ready,
    #[serde(rename = "needsHttps")]
    NeedsHttps,
    #[serde(rename = "needsGrant")]
    NeedsGrant,
    #[serde(rename = "unavailable")]
    Unavailable,
}
impl ::std::fmt::Display for NativeMeshFunnelState {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Ready => f.write_str("ready"),
            Self::NeedsHttps => f.write_str("needsHttps"),
            Self::NeedsGrant => f.write_str("needsGrant"),
            Self::Unavailable => f.write_str("unavailable"),
        }
    }
}
impl ::std::str::FromStr for NativeMeshFunnelState {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "ready" => Ok(Self::Ready),
            "needsHttps" => Ok(Self::NeedsHttps),
            "needsGrant" => Ok(Self::NeedsGrant),
            "unavailable" => Ok(Self::Unavailable),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for NativeMeshFunnelState {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeMeshFunnelState {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeMeshFunnelState {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`NativeMeshFunnelStatus`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"ports\","]
#[doc = "    \"state\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"enableUrl\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"ports\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"type\": \"integer\","]
#[doc = "        \"maximum\": 65535.0,"]
#[doc = "        \"minimum\": 1.0"]
#[doc = "      }"]
#[doc = "    },"]
#[doc = "    \"reason\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"state\": {"]
#[doc = "      \"$ref\": \"#/definitions/NativeMeshFunnelState\""]
#[doc = "    },"]
#[doc = "    \"text\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeMeshFunnelStatus {
    #[serde(
        rename = "enableUrl",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub enable_url: ::std::option::Option<NativeMeshFunnelStatusEnableUrl>,
    pub ports: ::std::vec::Vec<::std::num::NonZeroU64>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub reason: ::std::option::Option<::std::string::String>,
    pub state: NativeMeshFunnelState,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub text: ::std::option::Option<::std::string::String>,
}
impl NativeMeshFunnelStatus {
    pub fn builder() -> builder::NativeMeshFunnelStatus {
        Default::default()
    }
}
#[doc = "`NativeMeshFunnelStatusEnableUrl`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct NativeMeshFunnelStatusEnableUrl(::std::string::String);
impl ::std::ops::Deref for NativeMeshFunnelStatusEnableUrl {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<NativeMeshFunnelStatusEnableUrl> for ::std::string::String {
    fn from(value: NativeMeshFunnelStatusEnableUrl) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for NativeMeshFunnelStatusEnableUrl {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for NativeMeshFunnelStatusEnableUrl {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeMeshFunnelStatusEnableUrl {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeMeshFunnelStatusEnableUrl {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for NativeMeshFunnelStatusEnableUrl {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`NativeMeshServeUpdateParams`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"publicRoutes\","]
#[doc = "    \"serveId\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"publicRoutes\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/PublicServeRoute\""]
#[doc = "      },"]
#[doc = "      \"maxItems\": 1024"]
#[doc = "    },"]
#[doc = "    \"serveId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"vaultLease\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"pattern\": \"^v1\\\\.[1-9]\\\\d{3,4}\\\\.[0-9a-f]{64}\\\\.[0-9a-f]{64}$\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeMeshServeUpdateParams {
    #[serde(rename = "publicRoutes")]
    pub public_routes: ::std::vec::Vec<PublicServeRoute>,
    #[serde(rename = "serveId")]
    pub serve_id: NativeMeshServeUpdateParamsServeId,
    #[serde(
        rename = "vaultLease",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub vault_lease: ::std::option::Option<NativeMeshServeUpdateParamsVaultLease>,
}
impl NativeMeshServeUpdateParams {
    pub fn builder() -> builder::NativeMeshServeUpdateParams {
        Default::default()
    }
}
#[doc = "`NativeMeshServeUpdateParamsServeId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct NativeMeshServeUpdateParamsServeId(::std::string::String);
impl ::std::ops::Deref for NativeMeshServeUpdateParamsServeId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<NativeMeshServeUpdateParamsServeId> for ::std::string::String {
    fn from(value: NativeMeshServeUpdateParamsServeId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for NativeMeshServeUpdateParamsServeId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for NativeMeshServeUpdateParamsServeId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeMeshServeUpdateParamsServeId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeMeshServeUpdateParamsServeId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for NativeMeshServeUpdateParamsServeId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`NativeMeshServeUpdateParamsVaultLease`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"pattern\": \"^v1\\\\.[1-9]\\\\d{3,4}\\\\.[0-9a-f]{64}\\\\.[0-9a-f]{64}$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct NativeMeshServeUpdateParamsVaultLease(::std::string::String);
impl ::std::ops::Deref for NativeMeshServeUpdateParamsVaultLease {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<NativeMeshServeUpdateParamsVaultLease> for ::std::string::String {
    fn from(value: NativeMeshServeUpdateParamsVaultLease) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for NativeMeshServeUpdateParamsVaultLease {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| {
                ::regress::Regex::new("^v1\\.[1-9]\\d{3,4}\\.[0-9a-f]{64}\\.[0-9a-f]{64}$").unwrap()
            });
        if PATTERN.find(value).is_none() {
            return Err(
                "doesn't match pattern \"^v1\\.[1-9]\\d{3,4}\\.[0-9a-f]{64}\\.[0-9a-f]{64}$\""
                    .into(),
            );
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for NativeMeshServeUpdateParamsVaultLease {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeMeshServeUpdateParamsVaultLease {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeMeshServeUpdateParamsVaultLease {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for NativeMeshServeUpdateParamsVaultLease {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`NativeMeshServeUpdateResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"routes\","]
#[doc = "    \"serveId\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"routes\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"serveId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeMeshServeUpdateResult {
    pub routes: u64,
    #[serde(rename = "serveId")]
    pub serve_id: NativeMeshServeUpdateResultServeId,
}
impl NativeMeshServeUpdateResult {
    pub fn builder() -> builder::NativeMeshServeUpdateResult {
        Default::default()
    }
}
#[doc = "`NativeMeshServeUpdateResultServeId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct NativeMeshServeUpdateResultServeId(::std::string::String);
impl ::std::ops::Deref for NativeMeshServeUpdateResultServeId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<NativeMeshServeUpdateResultServeId> for ::std::string::String {
    fn from(value: NativeMeshServeUpdateResultServeId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for NativeMeshServeUpdateResultServeId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for NativeMeshServeUpdateResultServeId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeMeshServeUpdateResultServeId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeMeshServeUpdateResultServeId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for NativeMeshServeUpdateResultServeId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`NativePrepareRestartParams`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"reason\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"reason\": {"]
#[doc = "      \"$ref\": \"#/definitions/NativeRestartReason\""]
#[doc = "    },"]
#[doc = "    \"toVersion\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"maxLength\": 128,"]
#[doc = "      \"minLength\": 1"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativePrepareRestartParams {
    pub reason: NativeRestartReason,
    #[serde(
        rename = "toVersion",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub to_version: ::std::option::Option<NativePrepareRestartParamsToVersion>,
}
impl NativePrepareRestartParams {
    pub fn builder() -> builder::NativePrepareRestartParams {
        Default::default()
    }
}
#[doc = "`NativePrepareRestartParamsToVersion`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 128,"]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct NativePrepareRestartParamsToVersion(::std::string::String);
impl ::std::ops::Deref for NativePrepareRestartParamsToVersion {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<NativePrepareRestartParamsToVersion> for ::std::string::String {
    fn from(value: NativePrepareRestartParamsToVersion) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for NativePrepareRestartParamsToVersion {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 128usize {
            return Err("longer than 128 characters".into());
        }
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for NativePrepareRestartParamsToVersion {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativePrepareRestartParamsToVersion {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativePrepareRestartParamsToVersion {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for NativePrepareRestartParamsToVersion {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`NativePrepareRestartResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"recorded\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"recorded\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativePrepareRestartResult {
    pub recorded: bool,
}
impl NativePrepareRestartResult {
    pub fn builder() -> builder::NativePrepareRestartResult {
        Default::default()
    }
}
#[doc = "`NativeRestartReason`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"update\","]
#[doc = "    \"quit\","]
#[doc = "    \"logout\","]
#[doc = "    \"idle\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum NativeRestartReason {
    #[serde(rename = "update")]
    Update,
    #[serde(rename = "quit")]
    Quit,
    #[serde(rename = "logout")]
    Logout,
    #[serde(rename = "idle")]
    Idle,
}
impl ::std::fmt::Display for NativeRestartReason {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Update => f.write_str("update"),
            Self::Quit => f.write_str("quit"),
            Self::Logout => f.write_str("logout"),
            Self::Idle => f.write_str("idle"),
        }
    }
}
impl ::std::str::FromStr for NativeRestartReason {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "update" => Ok(Self::Update),
            "quit" => Ok(Self::Quit),
            "logout" => Ok(Self::Logout),
            "idle" => Ok(Self::Idle),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for NativeRestartReason {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeRestartReason {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeRestartReason {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`NativeShutdownParams`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"reason\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"reason\": {"]
#[doc = "      \"$ref\": \"#/definitions/NativeRestartReason\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeShutdownParams {
    pub reason: NativeRestartReason,
}
impl NativeShutdownParams {
    pub fn builder() -> builder::NativeShutdownParams {
        Default::default()
    }
}
#[doc = "`NativeShutdownResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"stopping\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"stopping\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeShutdownResult {
    pub stopping: bool,
}
impl NativeShutdownResult {
    pub fn builder() -> builder::NativeShutdownResult {
        Default::default()
    }
}
#[doc = "`NativeTerminalStartedForSetParams`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"sessionId\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"sessionId\": {"]
#[doc = "      \"$ref\": \"#/definitions/TerminalStartedForId\""]
#[doc = "    },"]
#[doc = "    \"startedFor\": {"]
#[doc = "      \"$ref\": \"#/definitions/TerminalStartedFor\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeTerminalStartedForSetParams {
    #[serde(rename = "sessionId")]
    pub session_id: TerminalStartedForId,
    #[serde(
        rename = "startedFor",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub started_for: ::std::option::Option<TerminalStartedFor>,
}
impl NativeTerminalStartedForSetParams {
    pub fn builder() -> builder::NativeTerminalStartedForSetParams {
        Default::default()
    }
}
#[doc = "`NativeTerminalStartedForSetResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
#[serde(transparent)]
pub struct NativeTerminalStartedForSetResult(
    pub ::serde_json::Map<::std::string::String, ::serde_json::Value>,
);
impl ::std::ops::Deref for NativeTerminalStartedForSetResult {
    type Target = ::serde_json::Map<::std::string::String, ::serde_json::Value>;
    fn deref(&self) -> &::serde_json::Map<::std::string::String, ::serde_json::Value> {
        &self.0
    }
}
impl ::std::convert::From<NativeTerminalStartedForSetResult>
    for ::serde_json::Map<::std::string::String, ::serde_json::Value>
{
    fn from(value: NativeTerminalStartedForSetResult) -> Self {
        value.0
    }
}
impl ::std::convert::From<::serde_json::Map<::std::string::String, ::serde_json::Value>>
    for NativeTerminalStartedForSetResult
{
    fn from(value: ::serde_json::Map<::std::string::String, ::serde_json::Value>) -> Self {
        Self(value)
    }
}
#[doc = "`NativeTickParams`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"bootId\","]
#[doc = "    \"seq\","]
#[doc = "    \"ts\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"bootId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"seq\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"ts\": {"]
#[doc = "      \"type\": \"integer\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeTickParams {
    #[serde(rename = "bootId")]
    pub boot_id: ::std::string::String,
    pub seq: u64,
    pub ts: i64,
}
impl NativeTickParams {
    pub fn builder() -> builder::NativeTickParams {
        Default::default()
    }
}
#[doc = "`NativeVitalsChild`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"terminal-cell\","]
#[doc = "    \"mesh-sidecar\","]
#[doc = "    \"freeway-host\","]
#[doc = "    \"other\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum NativeVitalsChild {
    #[serde(rename = "terminal-cell")]
    TerminalCell,
    #[serde(rename = "mesh-sidecar")]
    MeshSidecar,
    #[serde(rename = "freeway-host")]
    FreewayHost,
    #[serde(rename = "other")]
    Other,
}
impl ::std::fmt::Display for NativeVitalsChild {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::TerminalCell => f.write_str("terminal-cell"),
            Self::MeshSidecar => f.write_str("mesh-sidecar"),
            Self::FreewayHost => f.write_str("freeway-host"),
            Self::Other => f.write_str("other"),
        }
    }
}
impl ::std::str::FromStr for NativeVitalsChild {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "terminal-cell" => Ok(Self::TerminalCell),
            "mesh-sidecar" => Ok(Self::MeshSidecar),
            "freeway-host" => Ok(Self::FreewayHost),
            "other" => Ok(Self::Other),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for NativeVitalsChild {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeVitalsChild {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeVitalsChild {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`NativeVitalsOrigin`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"floor\","]
#[doc = "    \"child\","]
#[doc = "    \"watched\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum NativeVitalsOrigin {
    #[serde(rename = "floor")]
    Floor,
    #[serde(rename = "child")]
    Child,
    #[serde(rename = "watched")]
    Watched,
}
impl ::std::fmt::Display for NativeVitalsOrigin {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Floor => f.write_str("floor"),
            Self::Child => f.write_str("child"),
            Self::Watched => f.write_str("watched"),
        }
    }
}
impl ::std::str::FromStr for NativeVitalsOrigin {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "floor" => Ok(Self::Floor),
            "child" => Ok(Self::Child),
            "watched" => Ok(Self::Watched),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for NativeVitalsOrigin {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeVitalsOrigin {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeVitalsOrigin {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`NativeVitalsReading`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"cpuSystemUs\","]
#[doc = "    \"cpuUserUs\","]
#[doc = "    \"diskReadBytes\","]
#[doc = "    \"diskWrittenBytes\","]
#[doc = "    \"energyNj\","]
#[doc = "    \"footprintBytes\","]
#[doc = "    \"origin\","]
#[doc = "    \"pid\","]
#[doc = "    \"residentBytes\","]
#[doc = "    \"startedAt\","]
#[doc = "    \"wakeups\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"child\": {"]
#[doc = "      \"$ref\": \"#/definitions/NativeVitalsChild\""]
#[doc = "    },"]
#[doc = "    \"cpuSystemUs\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"cpuUserUs\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"diskReadBytes\": {"]
#[doc = "      \"anyOf\": ["]
#[doc = "        {"]
#[doc = "          \"type\": \"integer\","]
#[doc = "          \"minimum\": 0.0"]
#[doc = "        },"]
#[doc = "        {"]
#[doc = "          \"type\": \"null\""]
#[doc = "        }"]
#[doc = "      ]"]
#[doc = "    },"]
#[doc = "    \"diskWrittenBytes\": {"]
#[doc = "      \"anyOf\": ["]
#[doc = "        {"]
#[doc = "          \"type\": \"integer\","]
#[doc = "          \"minimum\": 0.0"]
#[doc = "        },"]
#[doc = "        {"]
#[doc = "          \"type\": \"null\""]
#[doc = "        }"]
#[doc = "      ]"]
#[doc = "    },"]
#[doc = "    \"energyNj\": {"]
#[doc = "      \"anyOf\": ["]
#[doc = "        {"]
#[doc = "          \"type\": \"integer\","]
#[doc = "          \"minimum\": 0.0"]
#[doc = "        },"]
#[doc = "        {"]
#[doc = "          \"type\": \"null\""]
#[doc = "        }"]
#[doc = "      ]"]
#[doc = "    },"]
#[doc = "    \"footprintBytes\": {"]
#[doc = "      \"anyOf\": ["]
#[doc = "        {"]
#[doc = "          \"type\": \"integer\","]
#[doc = "          \"minimum\": 0.0"]
#[doc = "        },"]
#[doc = "        {"]
#[doc = "          \"type\": \"null\""]
#[doc = "        }"]
#[doc = "      ]"]
#[doc = "    },"]
#[doc = "    \"origin\": {"]
#[doc = "      \"$ref\": \"#/definitions/NativeVitalsOrigin\""]
#[doc = "    },"]
#[doc = "    \"pid\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 1.0"]
#[doc = "    },"]
#[doc = "    \"residentBytes\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"startedAt\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"tree\": {"]
#[doc = "      \"$ref\": \"#/definitions/NativeVitalsTree\""]
#[doc = "    },"]
#[doc = "    \"wakeups\": {"]
#[doc = "      \"anyOf\": ["]
#[doc = "        {"]
#[doc = "          \"type\": \"integer\","]
#[doc = "          \"minimum\": 0.0"]
#[doc = "        },"]
#[doc = "        {"]
#[doc = "          \"type\": \"null\""]
#[doc = "        }"]
#[doc = "      ]"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeVitalsReading {
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub child: ::std::option::Option<NativeVitalsChild>,
    #[serde(rename = "cpuSystemUs")]
    pub cpu_system_us: u64,
    #[serde(rename = "cpuUserUs")]
    pub cpu_user_us: u64,
    #[serde(rename = "diskReadBytes")]
    pub disk_read_bytes: ::std::option::Option<u64>,
    #[serde(rename = "diskWrittenBytes")]
    pub disk_written_bytes: ::std::option::Option<u64>,
    #[serde(rename = "energyNj")]
    pub energy_nj: ::std::option::Option<u64>,
    #[serde(rename = "footprintBytes")]
    pub footprint_bytes: ::std::option::Option<u64>,
    pub origin: NativeVitalsOrigin,
    pub pid: ::std::num::NonZeroU64,
    #[serde(rename = "residentBytes")]
    pub resident_bytes: u64,
    #[serde(rename = "startedAt")]
    pub started_at: u64,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub tree: ::std::option::Option<NativeVitalsTree>,
    pub wakeups: ::std::option::Option<u64>,
}
impl NativeVitalsReading {
    pub fn builder() -> builder::NativeVitalsReading {
        Default::default()
    }
}
#[doc = "`NativeVitalsSample`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"rows\","]
#[doc = "    \"seq\","]
#[doc = "    \"time\","]
#[doc = "    \"tookUs\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"rows\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/NativeVitalsReading\""]
#[doc = "      },"]
#[doc = "      \"maxItems\": 512"]
#[doc = "    },"]
#[doc = "    \"seq\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 1.0"]
#[doc = "    },"]
#[doc = "    \"time\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"tookUs\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeVitalsSample {
    pub rows: ::std::vec::Vec<NativeVitalsReading>,
    pub seq: ::std::num::NonZeroU64,
    pub time: u64,
    #[serde(rename = "tookUs")]
    pub took_us: u64,
}
impl NativeVitalsSample {
    pub fn builder() -> builder::NativeVitalsSample {
        Default::default()
    }
}
#[doc = "`NativeVitalsSnapshot`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"bootId\","]
#[doc = "    \"intervalMs\","]
#[doc = "    \"oldestSeq\","]
#[doc = "    \"samples\","]
#[doc = "    \"state\","]
#[doc = "    \"v\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"bootId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"detail\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"maxLength\": 240"]
#[doc = "    },"]
#[doc = "    \"intervalMs\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 1.0"]
#[doc = "    },"]
#[doc = "    \"oldestSeq\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"samples\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/NativeVitalsSample\""]
#[doc = "      },"]
#[doc = "      \"maxItems\": 120"]
#[doc = "    },"]
#[doc = "    \"state\": {"]
#[doc = "      \"$ref\": \"#/definitions/NativeVitalsState\""]
#[doc = "    },"]
#[doc = "    \"v\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"maximum\": 1.0,"]
#[doc = "      \"minimum\": 1.0"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeVitalsSnapshot {
    #[serde(rename = "bootId")]
    pub boot_id: ::std::string::String,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub detail: ::std::option::Option<NativeVitalsSnapshotDetail>,
    #[serde(rename = "intervalMs")]
    pub interval_ms: ::std::num::NonZeroU64,
    #[serde(rename = "oldestSeq")]
    pub oldest_seq: u64,
    pub samples: ::std::vec::Vec<NativeVitalsSample>,
    pub state: NativeVitalsState,
    pub v: ::std::num::NonZeroU64,
}
impl NativeVitalsSnapshot {
    pub fn builder() -> builder::NativeVitalsSnapshot {
        Default::default()
    }
}
#[doc = "`NativeVitalsSnapshotDetail`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 240"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct NativeVitalsSnapshotDetail(::std::string::String);
impl ::std::ops::Deref for NativeVitalsSnapshotDetail {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<NativeVitalsSnapshotDetail> for ::std::string::String {
    fn from(value: NativeVitalsSnapshotDetail) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for NativeVitalsSnapshotDetail {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 240usize {
            return Err("longer than 240 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for NativeVitalsSnapshotDetail {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeVitalsSnapshotDetail {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeVitalsSnapshotDetail {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for NativeVitalsSnapshotDetail {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`NativeVitalsState`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"running\","]
#[doc = "    \"unavailable\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum NativeVitalsState {
    #[serde(rename = "running")]
    Running,
    #[serde(rename = "unavailable")]
    Unavailable,
}
impl ::std::fmt::Display for NativeVitalsState {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Running => f.write_str("running"),
            Self::Unavailable => f.write_str("unavailable"),
        }
    }
}
impl ::std::str::FromStr for NativeVitalsState {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "running" => Ok(Self::Running),
            "unavailable" => Ok(Self::Unavailable),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for NativeVitalsState {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for NativeVitalsState {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for NativeVitalsState {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`NativeVitalsSubscribeParams`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"properties\": {"]
#[doc = "    \"sinceSeq\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeVitalsSubscribeParams {
    #[serde(
        rename = "sinceSeq",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub since_seq: ::std::option::Option<u64>,
}
impl ::std::default::Default for NativeVitalsSubscribeParams {
    fn default() -> Self {
        Self {
            since_seq: Default::default(),
        }
    }
}
impl NativeVitalsSubscribeParams {
    pub fn builder() -> builder::NativeVitalsSubscribeParams {
        Default::default()
    }
}
#[doc = "`NativeVitalsSubscribeResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"snapshot\","]
#[doc = "    \"subId\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"snapshot\": {"]
#[doc = "      \"$ref\": \"#/definitions/NativeVitalsSnapshot\""]
#[doc = "    },"]
#[doc = "    \"subId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeVitalsSubscribeResult {
    pub snapshot: NativeVitalsSnapshot,
    #[serde(rename = "subId")]
    pub sub_id: ::std::string::String,
}
impl NativeVitalsSubscribeResult {
    pub fn builder() -> builder::NativeVitalsSubscribeResult {
        Default::default()
    }
}
#[doc = "`NativeVitalsTree`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"cpuUs\","]
#[doc = "    \"footprintBytes\","]
#[doc = "    \"processes\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"cpuUs\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"footprintBytes\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"processes\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeVitalsTree {
    #[serde(rename = "cpuUs")]
    pub cpu_us: u64,
    #[serde(rename = "footprintBytes")]
    pub footprint_bytes: u64,
    pub processes: u64,
}
impl NativeVitalsTree {
    pub fn builder() -> builder::NativeVitalsTree {
        Default::default()
    }
}
#[doc = "`NativeVitalsWatchEntry`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"pid\","]
#[doc = "    \"tree\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"pid\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 1.0"]
#[doc = "    },"]
#[doc = "    \"tree\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeVitalsWatchEntry {
    pub pid: ::std::num::NonZeroU64,
    pub tree: bool,
}
impl NativeVitalsWatchEntry {
    pub fn builder() -> builder::NativeVitalsWatchEntry {
        Default::default()
    }
}
#[doc = "`NativeVitalsWatchSetParams`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"watch\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"recording\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    },"]
#[doc = "    \"watch\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/NativeVitalsWatchEntry\""]
#[doc = "      },"]
#[doc = "      \"maxItems\": 256"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeVitalsWatchSetParams {
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub recording: ::std::option::Option<bool>,
    pub watch: ::std::vec::Vec<NativeVitalsWatchEntry>,
}
impl NativeVitalsWatchSetParams {
    pub fn builder() -> builder::NativeVitalsWatchSetParams {
        Default::default()
    }
}
#[doc = "`NativeVitalsWatchSetResult`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"watching\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"recording\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    },"]
#[doc = "    \"watching\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct NativeVitalsWatchSetResult {
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub recording: ::std::option::Option<bool>,
    pub watching: u64,
}
impl NativeVitalsWatchSetResult {
    pub fn builder() -> builder::NativeVitalsWatchSetResult {
        Default::default()
    }
}
#[doc = "`ObservedStaleCell`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"cellBootId\","]
#[doc = "    \"cellInstanceId\","]
#[doc = "    \"since\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"cellBootId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"cellInstanceId\": {"]
#[doc = "      \"type\": \"integer\""]
#[doc = "    },"]
#[doc = "    \"since\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct ObservedStaleCell {
    #[serde(rename = "cellBootId")]
    pub cell_boot_id: ObservedStaleCellCellBootId,
    #[serde(rename = "cellInstanceId")]
    pub cell_instance_id: i64,
    pub since: u64,
}
impl ObservedStaleCell {
    pub fn builder() -> builder::ObservedStaleCell {
        Default::default()
    }
}
#[doc = "`ObservedStaleCellCellBootId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct ObservedStaleCellCellBootId(::std::string::String);
impl ::std::ops::Deref for ObservedStaleCellCellBootId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<ObservedStaleCellCellBootId> for ::std::string::String {
    fn from(value: ObservedStaleCellCellBootId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for ObservedStaleCellCellBootId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for ObservedStaleCellCellBootId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for ObservedStaleCellCellBootId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for ObservedStaleCellCellBootId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for ObservedStaleCellCellBootId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`ObservedState`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"bootId\","]
#[doc = "    \"generation\","]
#[doc = "    \"terminals\","]
#[doc = "    \"workers\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"bootId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"generation\": {"]
#[doc = "      \"type\": \"integer\""]
#[doc = "    },"]
#[doc = "    \"inventoryBoundMs\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"staleCells\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/ObservedStaleCell\""]
#[doc = "      }"]
#[doc = "    },"]
#[doc = "    \"terminals\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/ObservedTerminal\""]
#[doc = "      }"]
#[doc = "    },"]
#[doc = "    \"workers\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/ObservedWorker\""]
#[doc = "      }"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct ObservedState {
    #[serde(rename = "bootId")]
    pub boot_id: ::std::string::String,
    pub generation: i64,
    #[serde(
        rename = "inventoryBoundMs",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub inventory_bound_ms: ::std::option::Option<u64>,
    #[serde(
        rename = "staleCells",
        default,
        skip_serializing_if = "::std::vec::Vec::is_empty"
    )]
    pub stale_cells: ::std::vec::Vec<ObservedStaleCell>,
    pub terminals: ::std::vec::Vec<ObservedTerminal>,
    pub workers: ::std::vec::Vec<ObservedWorker>,
}
impl ObservedState {
    pub fn builder() -> builder::ObservedState {
        Default::default()
    }
}
#[doc = "`ObservedTerminal`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"sessionId\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"activity\": {"]
#[doc = "      \"$ref\": \"#/definitions/ObservedTerminalActivity\""]
#[doc = "    },"]
#[doc = "    \"cell\": {"]
#[doc = "      \"$ref\": \"#/definitions/ObservedTerminalCell\""]
#[doc = "    },"]
#[doc = "    \"createdAt\": {"]
#[doc = "      \"type\": \"integer\""]
#[doc = "    },"]
#[doc = "    \"creationId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"cwd\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"exited\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    },"]
#[doc = "    \"inputUsed\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    },"]
#[doc = "    \"persistence\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"pid\": {"]
#[doc = "      \"type\": \"integer\""]
#[doc = "    },"]
#[doc = "    \"sessionId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"title\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct ObservedTerminal {
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub activity: ::std::option::Option<ObservedTerminalActivity>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub cell: ::std::option::Option<ObservedTerminalCell>,
    #[serde(
        rename = "createdAt",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub created_at: ::std::option::Option<i64>,
    #[serde(
        rename = "creationId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub creation_id: ::std::option::Option<::std::string::String>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub cwd: ::std::option::Option<::std::string::String>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub exited: ::std::option::Option<bool>,
    #[serde(
        rename = "inputUsed",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub input_used: ::std::option::Option<bool>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub persistence: ::std::option::Option<::std::string::String>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub pid: ::std::option::Option<i64>,
    #[serde(rename = "sessionId")]
    pub session_id: ::std::string::String,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub title: ::std::option::Option<::std::string::String>,
}
impl ObservedTerminal {
    pub fn builder() -> builder::ObservedTerminal {
        Default::default()
    }
}
#[doc = "`ObservedTerminalActivity`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"kind\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"kind\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct ObservedTerminalActivity {
    pub kind: ::std::string::String,
}
impl ObservedTerminalActivity {
    pub fn builder() -> builder::ObservedTerminalActivity {
        Default::default()
    }
}
#[doc = "`ObservedTerminalCell`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"cellBootId\","]
#[doc = "    \"cellInstanceId\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"cellBootId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"cellInstanceId\": {"]
#[doc = "      \"type\": \"integer\""]
#[doc = "    },"]
#[doc = "    \"role\": {"]
#[doc = "      \"$ref\": \"#/definitions/TerminalCellRole\""]
#[doc = "    },"]
#[doc = "    \"workloadClass\": {"]
#[doc = "      \"$ref\": \"#/definitions/TerminalWorkloadClass\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct ObservedTerminalCell {
    #[serde(rename = "cellBootId")]
    pub cell_boot_id: ::std::string::String,
    #[serde(rename = "cellInstanceId")]
    pub cell_instance_id: i64,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub role: ::std::option::Option<TerminalCellRole>,
    #[serde(
        rename = "workloadClass",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub workload_class: ::std::option::Option<TerminalWorkloadClass>,
}
impl ObservedTerminalCell {
    pub fn builder() -> builder::ObservedTerminalCell {
        Default::default()
    }
}
#[doc = "`ObservedWorker`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"id\","]
#[doc = "    \"state\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"id\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"state\": {"]
#[doc = "      \"$ref\": \"#/definitions/UnitState\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct ObservedWorker {
    pub id: ::std::string::String,
    pub state: UnitState,
}
impl ObservedWorker {
    pub fn builder() -> builder::ObservedWorker {
        Default::default()
    }
}
#[doc = "`PairingMac`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"bootId\","]
#[doc = "    \"mac\","]
#[doc = "    \"ts\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"bootId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"mac\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"nonce\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"ts\": {"]
#[doc = "      \"type\": \"integer\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct PairingMac {
    #[serde(rename = "bootId")]
    pub boot_id: ::std::string::String,
    pub mac: ::std::string::String,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub nonce: ::std::option::Option<::std::string::String>,
    pub ts: i64,
}
impl PairingMac {
    pub fn builder() -> builder::PairingMac {
        Default::default()
    }
}
#[doc = "`PeerInfo`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"id\","]
#[doc = "    \"online\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"addresses\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"type\": \"string\""]
#[doc = "      }"]
#[doc = "    },"]
#[doc = "    \"deviceId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"id\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"name\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"online\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    },"]
#[doc = "    \"whois\": {"]
#[doc = "      \"$ref\": \"#/definitions/WhoIsIdentity\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct PeerInfo {
    #[serde(default, skip_serializing_if = "::std::vec::Vec::is_empty")]
    pub addresses: ::std::vec::Vec<::std::string::String>,
    #[serde(
        rename = "deviceId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub device_id: ::std::option::Option<::std::string::String>,
    pub id: ::std::string::String,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub name: ::std::option::Option<::std::string::String>,
    pub online: bool,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub whois: ::std::option::Option<WhoIsIdentity>,
}
impl PeerInfo {
    pub fn builder() -> builder::PeerInfo {
        Default::default()
    }
}
#[doc = "`PingAck`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"bootId\","]
#[doc = "    \"ts\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"bootId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"ts\": {"]
#[doc = "      \"type\": \"integer\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct PingAck {
    #[serde(rename = "bootId")]
    pub boot_id: ::std::string::String,
    pub ts: i64,
}
impl PingAck {
    pub fn builder() -> builder::PingAck {
        Default::default()
    }
}
#[doc = "`PluginLogProvenanceV1`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"entry\","]
#[doc = "    \"id\","]
#[doc = "    \"installRevision\","]
#[doc = "    \"installSource\","]
#[doc = "    \"trust\","]
#[doc = "    \"version\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"entry\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"enum\": ["]
#[doc = "        \"renderer\","]
#[doc = "        \"service\","]
#[doc = "        \"utility\""]
#[doc = "      ]"]
#[doc = "    },"]
#[doc = "    \"id\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogBoundedIdentityV1\""]
#[doc = "    },"]
#[doc = "    \"installRevision\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"maxLength\": 128,"]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"installSource\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"enum\": ["]
#[doc = "        \"bundled\","]
#[doc = "        \"registry\","]
#[doc = "        \"peer\","]
#[doc = "        \"dev-link\""]
#[doc = "      ]"]
#[doc = "    },"]
#[doc = "    \"trust\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"enum\": ["]
#[doc = "        \"r0-bundled\","]
#[doc = "        \"r1-registry\","]
#[doc = "        \"r2-peer\","]
#[doc = "        \"r3-dev\""]
#[doc = "      ]"]
#[doc = "    },"]
#[doc = "    \"version\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"maxLength\": 64,"]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"windowId\": {"]
#[doc = "      \"$ref\": \"#/definitions/LogBoundedIdentityV1\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct PluginLogProvenanceV1 {
    pub entry: PluginLogProvenanceV1Entry,
    pub id: LogBoundedIdentityV1,
    #[serde(rename = "installRevision")]
    pub install_revision: PluginLogProvenanceV1InstallRevision,
    #[serde(rename = "installSource")]
    pub install_source: PluginLogProvenanceV1InstallSource,
    pub trust: PluginLogProvenanceV1Trust,
    pub version: PluginLogProvenanceV1Version,
    #[serde(
        rename = "windowId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub window_id: ::std::option::Option<LogBoundedIdentityV1>,
}
impl PluginLogProvenanceV1 {
    pub fn builder() -> builder::PluginLogProvenanceV1 {
        Default::default()
    }
}
#[doc = "`PluginLogProvenanceV1Entry`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"renderer\","]
#[doc = "    \"service\","]
#[doc = "    \"utility\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum PluginLogProvenanceV1Entry {
    #[serde(rename = "renderer")]
    Renderer,
    #[serde(rename = "service")]
    Service,
    #[serde(rename = "utility")]
    Utility,
}
impl ::std::fmt::Display for PluginLogProvenanceV1Entry {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Renderer => f.write_str("renderer"),
            Self::Service => f.write_str("service"),
            Self::Utility => f.write_str("utility"),
        }
    }
}
impl ::std::str::FromStr for PluginLogProvenanceV1Entry {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "renderer" => Ok(Self::Renderer),
            "service" => Ok(Self::Service),
            "utility" => Ok(Self::Utility),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for PluginLogProvenanceV1Entry {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for PluginLogProvenanceV1Entry {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for PluginLogProvenanceV1Entry {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`PluginLogProvenanceV1InstallRevision`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 128,"]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct PluginLogProvenanceV1InstallRevision(::std::string::String);
impl ::std::ops::Deref for PluginLogProvenanceV1InstallRevision {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<PluginLogProvenanceV1InstallRevision> for ::std::string::String {
    fn from(value: PluginLogProvenanceV1InstallRevision) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for PluginLogProvenanceV1InstallRevision {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 128usize {
            return Err("longer than 128 characters".into());
        }
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for PluginLogProvenanceV1InstallRevision {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for PluginLogProvenanceV1InstallRevision {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for PluginLogProvenanceV1InstallRevision {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for PluginLogProvenanceV1InstallRevision {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`PluginLogProvenanceV1InstallSource`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"bundled\","]
#[doc = "    \"registry\","]
#[doc = "    \"peer\","]
#[doc = "    \"dev-link\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum PluginLogProvenanceV1InstallSource {
    #[serde(rename = "bundled")]
    Bundled,
    #[serde(rename = "registry")]
    Registry,
    #[serde(rename = "peer")]
    Peer,
    #[serde(rename = "dev-link")]
    DevLink,
}
impl ::std::fmt::Display for PluginLogProvenanceV1InstallSource {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Bundled => f.write_str("bundled"),
            Self::Registry => f.write_str("registry"),
            Self::Peer => f.write_str("peer"),
            Self::DevLink => f.write_str("dev-link"),
        }
    }
}
impl ::std::str::FromStr for PluginLogProvenanceV1InstallSource {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "bundled" => Ok(Self::Bundled),
            "registry" => Ok(Self::Registry),
            "peer" => Ok(Self::Peer),
            "dev-link" => Ok(Self::DevLink),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for PluginLogProvenanceV1InstallSource {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for PluginLogProvenanceV1InstallSource {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for PluginLogProvenanceV1InstallSource {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`PluginLogProvenanceV1Trust`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"r0-bundled\","]
#[doc = "    \"r1-registry\","]
#[doc = "    \"r2-peer\","]
#[doc = "    \"r3-dev\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum PluginLogProvenanceV1Trust {
    #[serde(rename = "r0-bundled")]
    R0Bundled,
    #[serde(rename = "r1-registry")]
    R1Registry,
    #[serde(rename = "r2-peer")]
    R2Peer,
    #[serde(rename = "r3-dev")]
    R3Dev,
}
impl ::std::fmt::Display for PluginLogProvenanceV1Trust {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::R0Bundled => f.write_str("r0-bundled"),
            Self::R1Registry => f.write_str("r1-registry"),
            Self::R2Peer => f.write_str("r2-peer"),
            Self::R3Dev => f.write_str("r3-dev"),
        }
    }
}
impl ::std::str::FromStr for PluginLogProvenanceV1Trust {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "r0-bundled" => Ok(Self::R0Bundled),
            "r1-registry" => Ok(Self::R1Registry),
            "r2-peer" => Ok(Self::R2Peer),
            "r3-dev" => Ok(Self::R3Dev),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for PluginLogProvenanceV1Trust {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for PluginLogProvenanceV1Trust {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for PluginLogProvenanceV1Trust {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`PluginLogProvenanceV1Version`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 64,"]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct PluginLogProvenanceV1Version(::std::string::String);
impl ::std::ops::Deref for PluginLogProvenanceV1Version {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<PluginLogProvenanceV1Version> for ::std::string::String {
    fn from(value: PluginLogProvenanceV1Version) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for PluginLogProvenanceV1Version {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 64usize {
            return Err("longer than 64 characters".into());
        }
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for PluginLogProvenanceV1Version {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for PluginLogProvenanceV1Version {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for PluginLogProvenanceV1Version {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for PluginLogProvenanceV1Version {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`PublicServeRoute`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"dir\","]
#[doc = "    \"prefix\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"dir\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"fallback\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"const\": \"/index.html\""]
#[doc = "    },"]
#[doc = "    \"headers\": {"]
#[doc = "      \"$ref\": \"#/definitions/ServeHeaders\""]
#[doc = "    },"]
#[doc = "    \"prefix\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"pattern\": \"^\\\\/s\\\\/[a-z2-7]{26}$\""]
#[doc = "    },"]
#[doc = "    \"staticIndexSha256\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"pattern\": \"^[0-9a-f]{64}$\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct PublicServeRoute {
    pub dir: PublicServeRouteDir,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub fallback: ::std::option::Option<::std::string::String>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub headers: ::std::option::Option<ServeHeaders>,
    pub prefix: PublicServeRoutePrefix,
    #[serde(
        rename = "staticIndexSha256",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub static_index_sha256: ::std::option::Option<PublicServeRouteStaticIndexSha256>,
}
impl PublicServeRoute {
    pub fn builder() -> builder::PublicServeRoute {
        Default::default()
    }
}
#[doc = "`PublicServeRouteDir`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct PublicServeRouteDir(::std::string::String);
impl ::std::ops::Deref for PublicServeRouteDir {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<PublicServeRouteDir> for ::std::string::String {
    fn from(value: PublicServeRouteDir) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for PublicServeRouteDir {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for PublicServeRouteDir {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for PublicServeRouteDir {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for PublicServeRouteDir {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for PublicServeRouteDir {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`PublicServeRoutePrefix`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"pattern\": \"^\\\\/s\\\\/[a-z2-7]{26}$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct PublicServeRoutePrefix(::std::string::String);
impl ::std::ops::Deref for PublicServeRoutePrefix {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<PublicServeRoutePrefix> for ::std::string::String {
    fn from(value: PublicServeRoutePrefix) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for PublicServeRoutePrefix {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| ::regress::Regex::new("^\\/s\\/[a-z2-7]{26}$").unwrap());
        if PATTERN.find(value).is_none() {
            return Err("doesn't match pattern \"^\\/s\\/[a-z2-7]{26}$\"".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for PublicServeRoutePrefix {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for PublicServeRoutePrefix {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for PublicServeRoutePrefix {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for PublicServeRoutePrefix {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`PublicServeRouteStaticIndexSha256`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"pattern\": \"^[0-9a-f]{64}$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct PublicServeRouteStaticIndexSha256(::std::string::String);
impl ::std::ops::Deref for PublicServeRouteStaticIndexSha256 {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<PublicServeRouteStaticIndexSha256> for ::std::string::String {
    fn from(value: PublicServeRouteStaticIndexSha256) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for PublicServeRouteStaticIndexSha256 {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| ::regress::Regex::new("^[0-9a-f]{64}$").unwrap());
        if PATTERN.find(value).is_none() {
            return Err("doesn't match pattern \"^[0-9a-f]{64}$\"".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for PublicServeRouteStaticIndexSha256 {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for PublicServeRouteStaticIndexSha256 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for PublicServeRouteStaticIndexSha256 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for PublicServeRouteStaticIndexSha256 {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`RpcError`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"code\","]
#[doc = "    \"message\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"code\": {"]
#[doc = "      \"type\": \"integer\""]
#[doc = "    },"]
#[doc = "    \"data\": {"]
#[doc = "      \"$ref\": \"#/definitions/ErrorData\""]
#[doc = "    },"]
#[doc = "    \"message\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct RpcError {
    pub code: i64,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub data: ::std::option::Option<ErrorData>,
    pub message: ::std::string::String,
}
impl RpcError {
    pub fn builder() -> builder::RpcError {
        Default::default()
    }
}
#[doc = "`RpcFailure`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"error\","]
#[doc = "    \"id\","]
#[doc = "    \"jsonrpc\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"error\": {"]
#[doc = "      \"$ref\": \"#/definitions/RpcError\""]
#[doc = "    },"]
#[doc = "    \"id\": {"]
#[doc = "      \"$ref\": \"#/definitions/RpcId\""]
#[doc = "    },"]
#[doc = "    \"jsonrpc\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"const\": \"2.0\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct RpcFailure {
    pub error: RpcError,
    pub id: RpcId,
    pub jsonrpc: ::std::string::String,
}
impl RpcFailure {
    pub fn builder() -> builder::RpcFailure {
        Default::default()
    }
}
#[doc = "`RpcId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"anyOf\": ["]
#[doc = "    {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    {"]
#[doc = "      \"type\": \"integer\""]
#[doc = "    }"]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
#[serde(untagged)]
pub enum RpcId {
    String(::std::string::String),
    Integer(i64),
}
impl ::std::fmt::Display for RpcId {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match self {
            Self::String(x) => x.fmt(f),
            Self::Integer(x) => x.fmt(f),
        }
    }
}
impl ::std::convert::From<i64> for RpcId {
    fn from(value: i64) -> Self {
        Self::Integer(value)
    }
}
#[doc = "`RpcNotification`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"jsonrpc\","]
#[doc = "    \"method\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"jsonrpc\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"const\": \"2.0\""]
#[doc = "    },"]
#[doc = "    \"method\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"params\": {}"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct RpcNotification {
    pub jsonrpc: ::std::string::String,
    pub method: ::std::string::String,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub params: ::std::option::Option<::serde_json::Value>,
}
impl RpcNotification {
    pub fn builder() -> builder::RpcNotification {
        Default::default()
    }
}
#[doc = "`RpcRequest`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"id\","]
#[doc = "    \"jsonrpc\","]
#[doc = "    \"method\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"deadlineAt\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"id\": {"]
#[doc = "      \"$ref\": \"#/definitions/RpcId\""]
#[doc = "    },"]
#[doc = "    \"jsonrpc\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"const\": \"2.0\""]
#[doc = "    },"]
#[doc = "    \"method\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"params\": {}"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct RpcRequest {
    #[serde(
        rename = "deadlineAt",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub deadline_at: ::std::option::Option<u64>,
    pub id: RpcId,
    pub jsonrpc: ::std::string::String,
    pub method: ::std::string::String,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub params: ::std::option::Option<::serde_json::Value>,
}
impl RpcRequest {
    pub fn builder() -> builder::RpcRequest {
        Default::default()
    }
}
#[doc = "`RpcResponse`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"anyOf\": ["]
#[doc = "    {"]
#[doc = "      \"$ref\": \"#/definitions/RpcFailure\""]
#[doc = "    },"]
#[doc = "    {"]
#[doc = "      \"$ref\": \"#/definitions/RpcSuccess\""]
#[doc = "    }"]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
#[serde(untagged)]
pub enum RpcResponse {
    Failure(RpcFailure),
    Success(RpcSuccess),
}
impl ::std::convert::From<RpcFailure> for RpcResponse {
    fn from(value: RpcFailure) -> Self {
        Self::Failure(value)
    }
}
impl ::std::convert::From<RpcSuccess> for RpcResponse {
    fn from(value: RpcSuccess) -> Self {
        Self::Success(value)
    }
}
#[doc = "`RpcSuccess`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"id\","]
#[doc = "    \"jsonrpc\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"id\": {"]
#[doc = "      \"$ref\": \"#/definitions/RpcId\""]
#[doc = "    },"]
#[doc = "    \"jsonrpc\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"const\": \"2.0\""]
#[doc = "    },"]
#[doc = "    \"result\": {}"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct RpcSuccess {
    pub id: RpcId,
    pub jsonrpc: ::std::string::String,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub result: ::std::option::Option<::serde_json::Value>,
}
impl RpcSuccess {
    pub fn builder() -> builder::RpcSuccess {
        Default::default()
    }
}
#[doc = "`SemverString`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"pattern\": \"^\\\\d+\\\\.\\\\d+\\\\.\\\\d+(-[0-9A-Za-z.-]+)?$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct SemverString(::std::string::String);
impl ::std::ops::Deref for SemverString {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<SemverString> for ::std::string::String {
    fn from(value: SemverString) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for SemverString {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| {
                ::regress::Regex::new("^\\d+\\.\\d+\\.\\d+(-[0-9A-Za-z.-]+)?$").unwrap()
            });
        if PATTERN.find(value).is_none() {
            return Err("doesn't match pattern \"^\\d+\\.\\d+\\.\\d+(-[0-9A-Za-z.-]+)?$\"".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for SemverString {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for SemverString {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for SemverString {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for SemverString {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`ServeConfig`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"name\","]
#[doc = "    \"target\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"allow\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"type\": \"string\""]
#[doc = "      }"]
#[doc = "    },"]
#[doc = "    \"appApi\": {"]
#[doc = "      \"type\": \"object\","]
#[doc = "      \"required\": ["]
#[doc = "        \"pathSecret\","]
#[doc = "        \"targetPort\""]
#[doc = "      ],"]
#[doc = "      \"properties\": {"]
#[doc = "        \"pathSecret\": {"]
#[doc = "          \"type\": \"string\","]
#[doc = "          \"pattern\": \"^[A-Za-z0-9._-]{16,256}$\""]
#[doc = "        },"]
#[doc = "        \"targetPort\": {"]
#[doc = "          \"type\": \"integer\","]
#[doc = "          \"maximum\": 65535.0,"]
#[doc = "          \"minimum\": 1.0"]
#[doc = "        }"]
#[doc = "      },"]
#[doc = "      \"additionalProperties\": true"]
#[doc = "    },"]
#[doc = "    \"headers\": {"]
#[doc = "      \"$ref\": \"#/definitions/ServeHeaders\""]
#[doc = "    },"]
#[doc = "    \"listenPort\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"maximum\": 65535.0,"]
#[doc = "      \"minimum\": 1.0"]
#[doc = "    },"]
#[doc = "    \"name\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"pathSecret\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"previewDir\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"publicRoutes\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/PublicServeRoute\""]
#[doc = "      },"]
#[doc = "      \"maxItems\": 1024"]
#[doc = "    },"]
#[doc = "    \"routes\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/ServeRoute\""]
#[doc = "      }"]
#[doc = "    },"]
#[doc = "    \"secretDoor\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"enum\": ["]
#[doc = "        \"product\","]
#[doc = "        \"freeway\""]
#[doc = "      ]"]
#[doc = "    },"]
#[doc = "    \"serveId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"target\": {"]
#[doc = "      \"$ref\": \"#/definitions/ServeTarget\""]
#[doc = "    },"]
#[doc = "    \"tls\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    },"]
#[doc = "    \"vaultLease\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"pattern\": \"^v1\\\\.[1-9]\\\\d{3,4}\\\\.[0-9a-f]{64}\\\\.[0-9a-f]{64}$\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct ServeConfig {
    #[serde(default, skip_serializing_if = "::std::vec::Vec::is_empty")]
    pub allow: ::std::vec::Vec<::std::string::String>,
    #[serde(
        rename = "appApi",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub app_api: ::std::option::Option<ServeConfigAppApi>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub headers: ::std::option::Option<ServeHeaders>,
    #[serde(
        rename = "listenPort",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub listen_port: ::std::option::Option<::std::num::NonZeroU64>,
    pub name: ::std::string::String,
    #[serde(
        rename = "pathSecret",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub path_secret: ::std::option::Option<::std::string::String>,
    #[serde(
        rename = "previewDir",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub preview_dir: ::std::option::Option<ServeConfigPreviewDir>,
    #[serde(
        rename = "publicRoutes",
        default,
        skip_serializing_if = "::std::vec::Vec::is_empty"
    )]
    pub public_routes: ::std::vec::Vec<PublicServeRoute>,
    #[serde(default, skip_serializing_if = "::std::vec::Vec::is_empty")]
    pub routes: ::std::vec::Vec<ServeRoute>,
    #[serde(
        rename = "secretDoor",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub secret_door: ::std::option::Option<ServeConfigSecretDoor>,
    #[serde(
        rename = "serveId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub serve_id: ::std::option::Option<ServeConfigServeId>,
    pub target: ServeTarget,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub tls: ::std::option::Option<bool>,
    #[serde(
        rename = "vaultLease",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub vault_lease: ::std::option::Option<ServeConfigVaultLease>,
}
impl ServeConfig {
    pub fn builder() -> builder::ServeConfig {
        Default::default()
    }
}
#[doc = "`ServeConfigAppApi`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"pathSecret\","]
#[doc = "    \"targetPort\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"pathSecret\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"pattern\": \"^[A-Za-z0-9._-]{16,256}$\""]
#[doc = "    },"]
#[doc = "    \"targetPort\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"maximum\": 65535.0,"]
#[doc = "      \"minimum\": 1.0"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct ServeConfigAppApi {
    #[serde(rename = "pathSecret")]
    pub path_secret: ServeConfigAppApiPathSecret,
    #[serde(rename = "targetPort")]
    pub target_port: ::std::num::NonZeroU64,
}
impl ServeConfigAppApi {
    pub fn builder() -> builder::ServeConfigAppApi {
        Default::default()
    }
}
#[doc = "`ServeConfigAppApiPathSecret`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"pattern\": \"^[A-Za-z0-9._-]{16,256}$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct ServeConfigAppApiPathSecret(::std::string::String);
impl ::std::ops::Deref for ServeConfigAppApiPathSecret {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<ServeConfigAppApiPathSecret> for ::std::string::String {
    fn from(value: ServeConfigAppApiPathSecret) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for ServeConfigAppApiPathSecret {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| {
                ::regress::Regex::new("^[A-Za-z0-9._-]{16,256}$").unwrap()
            });
        if PATTERN.find(value).is_none() {
            return Err("doesn't match pattern \"^[A-Za-z0-9._-]{16,256}$\"".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for ServeConfigAppApiPathSecret {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for ServeConfigAppApiPathSecret {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for ServeConfigAppApiPathSecret {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for ServeConfigAppApiPathSecret {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`ServeConfigPreviewDir`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct ServeConfigPreviewDir(::std::string::String);
impl ::std::ops::Deref for ServeConfigPreviewDir {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<ServeConfigPreviewDir> for ::std::string::String {
    fn from(value: ServeConfigPreviewDir) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for ServeConfigPreviewDir {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for ServeConfigPreviewDir {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for ServeConfigPreviewDir {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for ServeConfigPreviewDir {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for ServeConfigPreviewDir {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`ServeConfigSecretDoor`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"product\","]
#[doc = "    \"freeway\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum ServeConfigSecretDoor {
    #[serde(rename = "product")]
    Product,
    #[serde(rename = "freeway")]
    Freeway,
}
impl ::std::fmt::Display for ServeConfigSecretDoor {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Product => f.write_str("product"),
            Self::Freeway => f.write_str("freeway"),
        }
    }
}
impl ::std::str::FromStr for ServeConfigSecretDoor {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "product" => Ok(Self::Product),
            "freeway" => Ok(Self::Freeway),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for ServeConfigSecretDoor {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for ServeConfigSecretDoor {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for ServeConfigSecretDoor {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`ServeConfigServeId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct ServeConfigServeId(::std::string::String);
impl ::std::ops::Deref for ServeConfigServeId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<ServeConfigServeId> for ::std::string::String {
    fn from(value: ServeConfigServeId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for ServeConfigServeId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for ServeConfigServeId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for ServeConfigServeId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for ServeConfigServeId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for ServeConfigServeId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`ServeConfigVaultLease`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"pattern\": \"^v1\\\\.[1-9]\\\\d{3,4}\\\\.[0-9a-f]{64}\\\\.[0-9a-f]{64}$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct ServeConfigVaultLease(::std::string::String);
impl ::std::ops::Deref for ServeConfigVaultLease {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<ServeConfigVaultLease> for ::std::string::String {
    fn from(value: ServeConfigVaultLease) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for ServeConfigVaultLease {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| {
                ::regress::Regex::new("^v1\\.[1-9]\\d{3,4}\\.[0-9a-f]{64}\\.[0-9a-f]{64}$").unwrap()
            });
        if PATTERN.find(value).is_none() {
            return Err(
                "doesn't match pattern \"^v1\\.[1-9]\\d{3,4}\\.[0-9a-f]{64}\\.[0-9a-f]{64}$\""
                    .into(),
            );
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for ServeConfigVaultLease {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for ServeConfigVaultLease {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for ServeConfigVaultLease {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for ServeConfigVaultLease {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`ServeEntry`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"listenPort\","]
#[doc = "    \"name\","]
#[doc = "    \"serveId\","]
#[doc = "    \"target\","]
#[doc = "    \"url\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"allow\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"type\": \"string\""]
#[doc = "      }"]
#[doc = "    },"]
#[doc = "    \"error\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"listenPort\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"maximum\": 65535.0,"]
#[doc = "      \"minimum\": 1.0"]
#[doc = "    },"]
#[doc = "    \"name\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"serveId\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"minLength\": 1"]
#[doc = "    },"]
#[doc = "    \"status\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"enum\": ["]
#[doc = "        \"starting\","]
#[doc = "        \"running\","]
#[doc = "        \"stopped\","]
#[doc = "        \"error\""]
#[doc = "      ]"]
#[doc = "    },"]
#[doc = "    \"target\": {"]
#[doc = "      \"$ref\": \"#/definitions/ServeTarget\""]
#[doc = "    },"]
#[doc = "    \"tls\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    },"]
#[doc = "    \"url\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct ServeEntry {
    #[serde(default, skip_serializing_if = "::std::vec::Vec::is_empty")]
    pub allow: ::std::vec::Vec<::std::string::String>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub error: ::std::option::Option<::std::string::String>,
    #[serde(rename = "listenPort")]
    pub listen_port: ::std::num::NonZeroU64,
    pub name: ::std::string::String,
    #[serde(rename = "serveId")]
    pub serve_id: ServeEntryServeId,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub status: ::std::option::Option<ServeEntryStatus>,
    pub target: ServeTarget,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub tls: ::std::option::Option<bool>,
    pub url: ::std::string::String,
}
impl ServeEntry {
    pub fn builder() -> builder::ServeEntry {
        Default::default()
    }
}
#[doc = "`ServeEntryServeId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct ServeEntryServeId(::std::string::String);
impl ::std::ops::Deref for ServeEntryServeId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<ServeEntryServeId> for ::std::string::String {
    fn from(value: ServeEntryServeId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for ServeEntryServeId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for ServeEntryServeId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for ServeEntryServeId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for ServeEntryServeId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for ServeEntryServeId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`ServeEntryStatus`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"starting\","]
#[doc = "    \"running\","]
#[doc = "    \"stopped\","]
#[doc = "    \"error\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum ServeEntryStatus {
    #[serde(rename = "starting")]
    Starting,
    #[serde(rename = "running")]
    Running,
    #[serde(rename = "stopped")]
    Stopped,
    #[serde(rename = "error")]
    Error,
}
impl ::std::fmt::Display for ServeEntryStatus {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Starting => f.write_str("starting"),
            Self::Running => f.write_str("running"),
            Self::Stopped => f.write_str("stopped"),
            Self::Error => f.write_str("error"),
        }
    }
}
impl ::std::str::FromStr for ServeEntryStatus {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "starting" => Ok(Self::Starting),
            "running" => Ok(Self::Running),
            "stopped" => Ok(Self::Stopped),
            "error" => Ok(Self::Error),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for ServeEntryStatus {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for ServeEntryStatus {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for ServeEntryStatus {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`ServeHeader`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"name\","]
#[doc = "    \"value\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"name\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"maxLength\": 64,"]
#[doc = "      \"minLength\": 1,"]
#[doc = "      \"pattern\": \"^[A-Za-z0-9-]+$\""]
#[doc = "    },"]
#[doc = "    \"value\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"maxLength\": 8192,"]
#[doc = "      \"minLength\": 1,"]
#[doc = "      \"pattern\": \"^[\\\\x21-\\\\x7e](?:[\\\\x21-\\\\x7e \\\\t]*[\\\\x21-\\\\x7e])?$\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct ServeHeader {
    pub name: ServeHeaderName,
    pub value: ServeHeaderValue,
}
impl ServeHeader {
    pub fn builder() -> builder::ServeHeader {
        Default::default()
    }
}
#[doc = "`ServeHeaderName`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 64,"]
#[doc = "  \"minLength\": 1,"]
#[doc = "  \"pattern\": \"^[A-Za-z0-9-]+$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct ServeHeaderName(::std::string::String);
impl ::std::ops::Deref for ServeHeaderName {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<ServeHeaderName> for ::std::string::String {
    fn from(value: ServeHeaderName) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for ServeHeaderName {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 64usize {
            return Err("longer than 64 characters".into());
        }
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| ::regress::Regex::new("^[A-Za-z0-9-]+$").unwrap());
        if PATTERN.find(value).is_none() {
            return Err("doesn't match pattern \"^[A-Za-z0-9-]+$\"".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for ServeHeaderName {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for ServeHeaderName {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for ServeHeaderName {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for ServeHeaderName {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`ServeHeaderValue`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 8192,"]
#[doc = "  \"minLength\": 1,"]
#[doc = "  \"pattern\": \"^[\\\\x21-\\\\x7e](?:[\\\\x21-\\\\x7e \\\\t]*[\\\\x21-\\\\x7e])?$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct ServeHeaderValue(::std::string::String);
impl ::std::ops::Deref for ServeHeaderValue {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<ServeHeaderValue> for ::std::string::String {
    fn from(value: ServeHeaderValue) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for ServeHeaderValue {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 8192usize {
            return Err("longer than 8192 characters".into());
        }
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| {
                ::regress::Regex::new("^[\\x21-\\x7e](?:[\\x21-\\x7e \\t]*[\\x21-\\x7e])?$")
                    .unwrap()
            });
        if PATTERN.find(value).is_none() {
            return Err(
                "doesn't match pattern \"^[\\x21-\\x7e](?:[\\x21-\\x7e \\t]*[\\x21-\\x7e])?$\""
                    .into(),
            );
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for ServeHeaderValue {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for ServeHeaderValue {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for ServeHeaderValue {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for ServeHeaderValue {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`ServeHeaders`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"array\","]
#[doc = "  \"items\": {"]
#[doc = "    \"$ref\": \"#/definitions/ServeHeader\""]
#[doc = "  },"]
#[doc = "  \"maxItems\": 32"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
#[serde(transparent)]
pub struct ServeHeaders(pub ::std::vec::Vec<ServeHeader>);
impl ::std::ops::Deref for ServeHeaders {
    type Target = ::std::vec::Vec<ServeHeader>;
    fn deref(&self) -> &::std::vec::Vec<ServeHeader> {
        &self.0
    }
}
impl ::std::convert::From<ServeHeaders> for ::std::vec::Vec<ServeHeader> {
    fn from(value: ServeHeaders) -> Self {
        value.0
    }
}
impl ::std::convert::From<::std::vec::Vec<ServeHeader>> for ServeHeaders {
    fn from(value: ::std::vec::Vec<ServeHeader>) -> Self {
        Self(value)
    }
}
#[doc = "`ServeRoute`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"prefix\","]
#[doc = "    \"targetPort\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"prefix\": {"]
#[doc = "      \"type\": \"string\","]
#[doc = "      \"pattern\": \"^\\\\/(?:[\\\\s\\\\S]*[^\\\\/])?$\""]
#[doc = "    },"]
#[doc = "    \"targetPort\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"maximum\": 65535.0,"]
#[doc = "      \"minimum\": 1.0"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct ServeRoute {
    pub prefix: ServeRoutePrefix,
    #[serde(rename = "targetPort")]
    pub target_port: ::std::num::NonZeroU64,
}
impl ServeRoute {
    pub fn builder() -> builder::ServeRoute {
        Default::default()
    }
}
#[doc = "`ServeRoutePrefix`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"pattern\": \"^\\\\/(?:[\\\\s\\\\S]*[^\\\\/])?$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct ServeRoutePrefix(::std::string::String);
impl ::std::ops::Deref for ServeRoutePrefix {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<ServeRoutePrefix> for ::std::string::String {
    fn from(value: ServeRoutePrefix) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for ServeRoutePrefix {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| {
                ::regress::Regex::new("^\\/(?:[\\s\\S]*[^\\/])?$").unwrap()
            });
        if PATTERN.find(value).is_none() {
            return Err("doesn't match pattern \"^\\/(?:[\\s\\S]*[^\\/])?$\"".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for ServeRoutePrefix {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for ServeRoutePrefix {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for ServeRoutePrefix {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for ServeRoutePrefix {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`ServeTarget`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"anyOf\": ["]
#[doc = "    {"]
#[doc = "      \"type\": \"object\","]
#[doc = "      \"required\": ["]
#[doc = "        \"kind\","]
#[doc = "        \"port\""]
#[doc = "      ],"]
#[doc = "      \"properties\": {"]
#[doc = "        \"kind\": {"]
#[doc = "          \"type\": \"string\","]
#[doc = "          \"const\": \"port\""]
#[doc = "        },"]
#[doc = "        \"port\": {"]
#[doc = "          \"type\": \"integer\","]
#[doc = "          \"maximum\": 65535.0,"]
#[doc = "          \"minimum\": 1.0"]
#[doc = "        },"]
#[doc = "        \"scheme\": {"]
#[doc = "          \"type\": \"string\","]
#[doc = "          \"enum\": ["]
#[doc = "            \"http\","]
#[doc = "            \"https\""]
#[doc = "          ]"]
#[doc = "        }"]
#[doc = "      },"]
#[doc = "      \"additionalProperties\": true"]
#[doc = "    },"]
#[doc = "    {"]
#[doc = "      \"type\": \"object\","]
#[doc = "      \"required\": ["]
#[doc = "        \"kind\","]
#[doc = "        \"path\""]
#[doc = "      ],"]
#[doc = "      \"properties\": {"]
#[doc = "        \"fallback\": {"]
#[doc = "          \"type\": \"string\","]
#[doc = "          \"const\": \"/index.html\""]
#[doc = "        },"]
#[doc = "        \"kind\": {"]
#[doc = "          \"type\": \"string\","]
#[doc = "          \"const\": \"dir\""]
#[doc = "        },"]
#[doc = "        \"path\": {"]
#[doc = "          \"type\": \"string\""]
#[doc = "        },"]
#[doc = "        \"staticIndexSha256\": {"]
#[doc = "          \"type\": \"string\","]
#[doc = "          \"pattern\": \"^[0-9a-f]{64}$\""]
#[doc = "        }"]
#[doc = "      },"]
#[doc = "      \"additionalProperties\": true"]
#[doc = "    },"]
#[doc = "    {"]
#[doc = "      \"type\": \"object\","]
#[doc = "      \"required\": ["]
#[doc = "        \"kind\""]
#[doc = "      ],"]
#[doc = "      \"properties\": {"]
#[doc = "        \"kind\": {"]
#[doc = "          \"type\": \"string\","]
#[doc = "          \"const\": \"routes\""]
#[doc = "        }"]
#[doc = "      },"]
#[doc = "      \"additionalProperties\": true"]
#[doc = "    },"]
#[doc = "    {"]
#[doc = "      \"type\": \"object\","]
#[doc = "      \"required\": ["]
#[doc = "        \"kind\""]
#[doc = "      ],"]
#[doc = "      \"properties\": {"]
#[doc = "        \"kind\": {"]
#[doc = "          \"type\": \"string\","]
#[doc = "          \"const\": \"public\""]
#[doc = "        }"]
#[doc = "      },"]
#[doc = "      \"additionalProperties\": true"]
#[doc = "    }"]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
#[serde(untagged)]
pub enum ServeTarget {
    Variant0 {
        kind: ::std::string::String,
        port: ::std::num::NonZeroU64,
        #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
        scheme: ::std::option::Option<ServeTargetVariant0Scheme>,
    },
    Variant1 {
        #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
        fallback: ::std::option::Option<::std::string::String>,
        kind: ::std::string::String,
        path: ::std::string::String,
        #[serde(
            rename = "staticIndexSha256",
            default,
            skip_serializing_if = "::std::option::Option::is_none"
        )]
        static_index_sha256: ::std::option::Option<ServeTargetVariant1StaticIndexSha256>,
    },
    Variant2 {
        kind: ::std::string::String,
    },
    Variant3 {
        kind: ::std::string::String,
    },
}
#[doc = "`ServeTargetVariant0Scheme`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"http\","]
#[doc = "    \"https\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum ServeTargetVariant0Scheme {
    #[serde(rename = "http")]
    Http,
    #[serde(rename = "https")]
    Https,
}
impl ::std::fmt::Display for ServeTargetVariant0Scheme {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Http => f.write_str("http"),
            Self::Https => f.write_str("https"),
        }
    }
}
impl ::std::str::FromStr for ServeTargetVariant0Scheme {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "http" => Ok(Self::Http),
            "https" => Ok(Self::Https),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for ServeTargetVariant0Scheme {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for ServeTargetVariant0Scheme {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for ServeTargetVariant0Scheme {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`ServeTargetVariant1StaticIndexSha256`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"pattern\": \"^[0-9a-f]{64}$\""]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct ServeTargetVariant1StaticIndexSha256(::std::string::String);
impl ::std::ops::Deref for ServeTargetVariant1StaticIndexSha256 {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<ServeTargetVariant1StaticIndexSha256> for ::std::string::String {
    fn from(value: ServeTargetVariant1StaticIndexSha256) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for ServeTargetVariant1StaticIndexSha256 {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        static PATTERN: ::std::sync::LazyLock<::regress::Regex> =
            ::std::sync::LazyLock::new(|| ::regress::Regex::new("^[0-9a-f]{64}$").unwrap());
        if PATTERN.find(value).is_none() {
            return Err("doesn't match pattern \"^[0-9a-f]{64}$\"".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for ServeTargetVariant1StaticIndexSha256 {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for ServeTargetVariant1StaticIndexSha256 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for ServeTargetVariant1StaticIndexSha256 {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for ServeTargetVariant1StaticIndexSha256 {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`ServerKind`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"fieldd\","]
#[doc = "    \"field-native\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum ServerKind {
    #[serde(rename = "fieldd")]
    Fieldd,
    #[serde(rename = "field-native")]
    FieldNative,
}
impl ::std::fmt::Display for ServerKind {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Fieldd => f.write_str("fieldd"),
            Self::FieldNative => f.write_str("field-native"),
        }
    }
}
impl ::std::str::FromStr for ServerKind {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "fieldd" => Ok(Self::Fieldd),
            "field-native" => Ok(Self::FieldNative),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for ServerKind {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for ServerKind {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for ServerKind {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`StoreSnapshot`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"slices\","]
#[doc = "    \"storeId\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"slices\": {"]
#[doc = "      \"type\": \"object\","]
#[doc = "      \"additionalProperties\": {}"]
#[doc = "    },"]
#[doc = "    \"storeId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct StoreSnapshot {
    pub slices: ::serde_json::Map<::std::string::String, ::serde_json::Value>,
    #[serde(rename = "storeId")]
    pub store_id: ::std::string::String,
}
impl StoreSnapshot {
    pub fn builder() -> builder::StoreSnapshot {
        Default::default()
    }
}
#[doc = "`TerminalCellRole`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"class\","]
#[doc = "    \"solo\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum TerminalCellRole {
    #[serde(rename = "class")]
    Class,
    #[serde(rename = "solo")]
    Solo,
}
impl ::std::fmt::Display for TerminalCellRole {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Class => f.write_str("class"),
            Self::Solo => f.write_str("solo"),
        }
    }
}
impl ::std::str::FromStr for TerminalCellRole {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "class" => Ok(Self::Class),
            "solo" => Ok(Self::Solo),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for TerminalCellRole {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for TerminalCellRole {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for TerminalCellRole {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`TerminalEndpoints`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"authToken\","]
#[doc = "    \"controlSocket\","]
#[doc = "    \"frameSocket\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"authToken\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"controlSocket\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"frameSocket\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct TerminalEndpoints {
    #[serde(rename = "authToken")]
    pub auth_token: ::std::string::String,
    #[serde(rename = "controlSocket")]
    pub control_socket: ::std::string::String,
    #[serde(rename = "frameSocket")]
    pub frame_socket: ::std::string::String,
}
impl TerminalEndpoints {
    pub fn builder() -> builder::TerminalEndpoints {
        Default::default()
    }
}
#[doc = "`TerminalRouteCell`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"cellBootId\","]
#[doc = "    \"cellInstanceId\","]
#[doc = "    \"endpoints\","]
#[doc = "    \"pid\","]
#[doc = "    \"tokenGeneration\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"cellBootId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"cellInstanceId\": {"]
#[doc = "      \"type\": \"integer\""]
#[doc = "    },"]
#[doc = "    \"doors\": {"]
#[doc = "      \"$ref\": \"#/definitions/CellEndpointSet\""]
#[doc = "    },"]
#[doc = "    \"endpoints\": {"]
#[doc = "      \"$ref\": \"#/definitions/TerminalEndpoints\""]
#[doc = "    },"]
#[doc = "    \"grantKey\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"grantKeyGeneration\": {"]
#[doc = "      \"type\": \"integer\""]
#[doc = "    },"]
#[doc = "    \"pid\": {"]
#[doc = "      \"type\": \"integer\""]
#[doc = "    },"]
#[doc = "    \"role\": {"]
#[doc = "      \"$ref\": \"#/definitions/TerminalCellRole\""]
#[doc = "    },"]
#[doc = "    \"tokenGeneration\": {"]
#[doc = "      \"type\": \"integer\""]
#[doc = "    },"]
#[doc = "    \"workloadClass\": {"]
#[doc = "      \"$ref\": \"#/definitions/TerminalWorkloadClass\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct TerminalRouteCell {
    #[serde(rename = "cellBootId")]
    pub cell_boot_id: ::std::string::String,
    #[serde(rename = "cellInstanceId")]
    pub cell_instance_id: i64,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub doors: ::std::option::Option<CellEndpointSet>,
    pub endpoints: TerminalEndpoints,
    #[serde(
        rename = "grantKey",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub grant_key: ::std::option::Option<::std::string::String>,
    #[serde(
        rename = "grantKeyGeneration",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub grant_key_generation: ::std::option::Option<i64>,
    pub pid: i64,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub role: ::std::option::Option<TerminalCellRole>,
    #[serde(rename = "tokenGeneration")]
    pub token_generation: i64,
    #[serde(
        rename = "workloadClass",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub workload_class: ::std::option::Option<TerminalWorkloadClass>,
}
impl TerminalRouteCell {
    pub fn builder() -> builder::TerminalRouteCell {
        Default::default()
    }
}
#[doc = "`TerminalRouteSnapshot`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"cells\","]
#[doc = "    \"revision\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"cells\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/TerminalRouteCell\""]
#[doc = "      }"]
#[doc = "    },"]
#[doc = "    \"revision\": {"]
#[doc = "      \"type\": \"integer\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct TerminalRouteSnapshot {
    pub cells: ::std::vec::Vec<TerminalRouteCell>,
    pub revision: i64,
}
impl TerminalRouteSnapshot {
    pub fn builder() -> builder::TerminalRouteSnapshot {
        Default::default()
    }
}
#[doc = "`TerminalRoutesStreamPayload`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"cells\","]
#[doc = "    \"revision\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"cells\": {"]
#[doc = "      \"type\": \"array\","]
#[doc = "      \"items\": {"]
#[doc = "        \"$ref\": \"#/definitions/TerminalRouteCell\""]
#[doc = "      }"]
#[doc = "    },"]
#[doc = "    \"revision\": {"]
#[doc = "      \"type\": \"integer\""]
#[doc = "    },"]
#[doc = "    \"terminalMesh\": {"]
#[doc = "      \"type\": \"boolean\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct TerminalRoutesStreamPayload {
    pub cells: ::std::vec::Vec<TerminalRouteCell>,
    pub revision: i64,
    #[serde(
        rename = "terminalMesh",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub terminal_mesh: ::std::option::Option<bool>,
}
impl TerminalRoutesStreamPayload {
    pub fn builder() -> builder::TerminalRoutesStreamPayload {
        Default::default()
    }
}
#[doc = "`TerminalStartedFor`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"run\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"process\": {"]
#[doc = "      \"$ref\": \"#/definitions/TerminalStartedForProcess\""]
#[doc = "    },"]
#[doc = "    \"root\": {"]
#[doc = "      \"$ref\": \"#/definitions/TerminalStartedForId\""]
#[doc = "    },"]
#[doc = "    \"run\": {"]
#[doc = "      \"$ref\": \"#/definitions/TerminalStartedForId\""]
#[doc = "    },"]
#[doc = "    \"spark\": {"]
#[doc = "      \"$ref\": \"#/definitions/TerminalStartedForId\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct TerminalStartedFor {
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub process: ::std::option::Option<TerminalStartedForProcess>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub root: ::std::option::Option<TerminalStartedForId>,
    pub run: TerminalStartedForId,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub spark: ::std::option::Option<TerminalStartedForId>,
}
impl TerminalStartedFor {
    pub fn builder() -> builder::TerminalStartedFor {
        Default::default()
    }
}
#[doc = "`TerminalStartedForEntry`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"run\","]
#[doc = "    \"sessionId\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"process\": {"]
#[doc = "      \"$ref\": \"#/definitions/TerminalStartedForProcess\""]
#[doc = "    },"]
#[doc = "    \"root\": {"]
#[doc = "      \"$ref\": \"#/definitions/TerminalStartedForId\""]
#[doc = "    },"]
#[doc = "    \"run\": {"]
#[doc = "      \"$ref\": \"#/definitions/TerminalStartedForId\""]
#[doc = "    },"]
#[doc = "    \"sessionId\": {"]
#[doc = "      \"$ref\": \"#/definitions/TerminalStartedForId\""]
#[doc = "    },"]
#[doc = "    \"spark\": {"]
#[doc = "      \"$ref\": \"#/definitions/TerminalStartedForId\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct TerminalStartedForEntry {
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub process: ::std::option::Option<TerminalStartedForProcess>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub root: ::std::option::Option<TerminalStartedForId>,
    pub run: TerminalStartedForId,
    #[serde(rename = "sessionId")]
    pub session_id: TerminalStartedForId,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub spark: ::std::option::Option<TerminalStartedForId>,
}
impl TerminalStartedForEntry {
    pub fn builder() -> builder::TerminalStartedForEntry {
        Default::default()
    }
}
#[doc = "`TerminalStartedForId`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"maxLength\": 128,"]
#[doc = "  \"minLength\": 1"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Serialize, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
#[serde(transparent)]
pub struct TerminalStartedForId(::std::string::String);
impl ::std::ops::Deref for TerminalStartedForId {
    type Target = ::std::string::String;
    fn deref(&self) -> &::std::string::String {
        &self.0
    }
}
impl ::std::convert::From<TerminalStartedForId> for ::std::string::String {
    fn from(value: TerminalStartedForId) -> Self {
        value.0
    }
}
impl ::std::str::FromStr for TerminalStartedForId {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        if value.chars().count() > 128usize {
            return Err("longer than 128 characters".into());
        }
        if value.chars().count() < 1usize {
            return Err("shorter than 1 characters".into());
        }
        Ok(Self(value.to_string()))
    }
}
impl ::std::convert::TryFrom<&str> for TerminalStartedForId {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for TerminalStartedForId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for TerminalStartedForId {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl<'de> ::serde::Deserialize<'de> for TerminalStartedForId {
    fn deserialize<D>(deserializer: D) -> ::std::result::Result<Self, D::Error>
    where
        D: ::serde::Deserializer<'de>,
    {
        ::std::string::String::deserialize(deserializer)?
            .parse()
            .map_err(|e: self::error::ConversionError| {
                <D::Error as ::serde::de::Error>::custom(e.to_string())
            })
    }
}
#[doc = "`TerminalStartedForProcess`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"pid\","]
#[doc = "    \"startedAtMs\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"pid\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 2.0"]
#[doc = "    },"]
#[doc = "    \"startedAtMs\": {"]
#[doc = "      \"type\": \"integer\","]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct TerminalStartedForProcess {
    pub pid: i64,
    #[serde(rename = "startedAtMs")]
    pub started_at_ms: u64,
}
impl TerminalStartedForProcess {
    pub fn builder() -> builder::TerminalStartedForProcess {
        Default::default()
    }
}
#[doc = "`TerminalWorkloadClass`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"agent\","]
#[doc = "    \"interactive\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum TerminalWorkloadClass {
    #[serde(rename = "agent")]
    Agent,
    #[serde(rename = "interactive")]
    Interactive,
}
impl ::std::fmt::Display for TerminalWorkloadClass {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Agent => f.write_str("agent"),
            Self::Interactive => f.write_str("interactive"),
        }
    }
}
impl ::std::str::FromStr for TerminalWorkloadClass {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "agent" => Ok(Self::Agent),
            "interactive" => Ok(Self::Interactive),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for TerminalWorkloadClass {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for TerminalWorkloadClass {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for TerminalWorkloadClass {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`UnavailableDetails`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"service\","]
#[doc = "    \"state\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"device\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"progress\": {"]
#[doc = "      \"type\": \"number\","]
#[doc = "      \"maximum\": 1.0,"]
#[doc = "      \"minimum\": 0.0"]
#[doc = "    },"]
#[doc = "    \"service\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"state\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct UnavailableDetails {
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub device: ::std::option::Option<::std::string::String>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub progress: ::std::option::Option<f64>,
    pub service: ::std::string::String,
    pub state: ::std::string::String,
}
impl UnavailableDetails {
    pub fn builder() -> builder::UnavailableDetails {
        Default::default()
    }
}
#[doc = "`UnitHealth`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"state\","]
#[doc = "    \"unit\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"authUrl\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"detail\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"state\": {"]
#[doc = "      \"$ref\": \"#/definitions/UnitState\""]
#[doc = "    },"]
#[doc = "    \"unit\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct UnitHealth {
    #[serde(
        rename = "authUrl",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub auth_url: ::std::option::Option<::std::string::String>,
    #[serde(default, skip_serializing_if = "::std::option::Option::is_none")]
    pub detail: ::std::option::Option<::std::string::String>,
    pub state: UnitState,
    pub unit: ::std::string::String,
}
impl UnitHealth {
    pub fn builder() -> builder::UnitHealth {
        Default::default()
    }
}
#[doc = "`UnitState`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"string\","]
#[doc = "  \"enum\": ["]
#[doc = "    \"starting\","]
#[doc = "    \"up\","]
#[doc = "    \"degraded\","]
#[doc = "    \"crashed\","]
#[doc = "    \"disabled\""]
#[doc = "  ]"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(
    :: serde :: Deserialize,
    :: serde :: Serialize,
    Clone,
    Copy,
    Debug,
    Eq,
    Hash,
    Ord,
    PartialEq,
    PartialOrd,
)]
pub enum UnitState {
    #[serde(rename = "starting")]
    Starting,
    #[serde(rename = "up")]
    Up,
    #[serde(rename = "degraded")]
    Degraded,
    #[serde(rename = "crashed")]
    Crashed,
    #[serde(rename = "disabled")]
    Disabled,
}
impl ::std::fmt::Display for UnitState {
    fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
        match *self {
            Self::Starting => f.write_str("starting"),
            Self::Up => f.write_str("up"),
            Self::Degraded => f.write_str("degraded"),
            Self::Crashed => f.write_str("crashed"),
            Self::Disabled => f.write_str("disabled"),
        }
    }
}
impl ::std::str::FromStr for UnitState {
    type Err = self::error::ConversionError;
    fn from_str(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        match value {
            "starting" => Ok(Self::Starting),
            "up" => Ok(Self::Up),
            "degraded" => Ok(Self::Degraded),
            "crashed" => Ok(Self::Crashed),
            "disabled" => Ok(Self::Disabled),
            _ => Err("invalid value".into()),
        }
    }
}
impl ::std::convert::TryFrom<&str> for UnitState {
    type Error = self::error::ConversionError;
    fn try_from(value: &str) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<&::std::string::String> for UnitState {
    type Error = self::error::ConversionError;
    fn try_from(
        value: &::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
impl ::std::convert::TryFrom<::std::string::String> for UnitState {
    type Error = self::error::ConversionError;
    fn try_from(
        value: ::std::string::String,
    ) -> ::std::result::Result<Self, self::error::ConversionError> {
        value.parse()
    }
}
#[doc = "`WhoIsIdentity`"]
#[doc = r""]
#[doc = r" <details><summary>JSON schema</summary>"]
#[doc = r""]
#[doc = r" ```json"]
#[doc = "{"]
#[doc = "  \"type\": \"object\","]
#[doc = "  \"required\": ["]
#[doc = "    \"login\""]
#[doc = "  ],"]
#[doc = "  \"properties\": {"]
#[doc = "    \"deviceName\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"login\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    },"]
#[doc = "    \"tailscaleId\": {"]
#[doc = "      \"type\": \"string\""]
#[doc = "    }"]
#[doc = "  },"]
#[doc = "  \"additionalProperties\": true"]
#[doc = "}"]
#[doc = r" ```"]
#[doc = r" </details>"]
#[derive(:: serde :: Deserialize, :: serde :: Serialize, Clone, Debug)]
pub struct WhoIsIdentity {
    #[serde(
        rename = "deviceName",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub device_name: ::std::option::Option<::std::string::String>,
    pub login: ::std::string::String,
    #[serde(
        rename = "tailscaleId",
        default,
        skip_serializing_if = "::std::option::Option::is_none"
    )]
    pub tailscale_id: ::std::option::Option<::std::string::String>,
}
impl WhoIsIdentity {
    pub fn builder() -> builder::WhoIsIdentity {
        Default::default()
    }
}
#[doc = r" Types for composing complex structures."]
pub mod builder {
    #[derive(Clone, Debug)]
    pub struct CellEndpointSet {
        control_url: ::std::result::Result<super::CellEndpointSetControlUrl, ::std::string::String>,
        frames_url: ::std::result::Result<super::CellEndpointSetFramesUrl, ::std::string::String>,
    }
    impl ::std::default::Default for CellEndpointSet {
        fn default() -> Self {
            Self {
                control_url: Err("no value supplied for control_url".to_string()),
                frames_url: Err("no value supplied for frames_url".to_string()),
            }
        }
    }
    impl CellEndpointSet {
        pub fn control_url<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::CellEndpointSetControlUrl>,
            T::Error: ::std::fmt::Display,
        {
            self.control_url = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for control_url: {e}"));
            self
        }
        pub fn frames_url<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::CellEndpointSetFramesUrl>,
            T::Error: ::std::fmt::Display,
        {
            self.frames_url = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for frames_url: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<CellEndpointSet> for super::CellEndpointSet {
        type Error = super::error::ConversionError;
        fn try_from(
            value: CellEndpointSet,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                control_url: value.control_url?,
                frames_url: value.frames_url?,
            })
        }
    }
    impl ::std::convert::From<super::CellEndpointSet> for CellEndpointSet {
        fn from(value: super::CellEndpointSet) -> Self {
            Self {
                control_url: Ok(value.control_url),
                frames_url: Ok(value.frames_url),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct DesiredState {
        generation: ::std::result::Result<i64, ::std::string::String>,
        mesh_config:
            ::std::result::Result<::std::option::Option<super::MeshConfig>, ::std::string::String>,
        observed_boot_id: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        terminals:
            ::std::result::Result<::std::vec::Vec<super::DesiredTerminal>, ::std::string::String>,
        workers:
            ::std::result::Result<::std::vec::Vec<super::DesiredWorker>, ::std::string::String>,
    }
    impl ::std::default::Default for DesiredState {
        fn default() -> Self {
            Self {
                generation: Err("no value supplied for generation".to_string()),
                mesh_config: Ok(Default::default()),
                observed_boot_id: Ok(Default::default()),
                terminals: Err("no value supplied for terminals".to_string()),
                workers: Err("no value supplied for workers".to_string()),
            }
        }
    }
    impl DesiredState {
        pub fn generation<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<i64>,
            T::Error: ::std::fmt::Display,
        {
            self.generation = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for generation: {e}"));
            self
        }
        pub fn mesh_config<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::MeshConfig>>,
            T::Error: ::std::fmt::Display,
        {
            self.mesh_config = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for mesh_config: {e}"));
            self
        }
        pub fn observed_boot_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.observed_boot_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for observed_boot_id: {e}"));
            self
        }
        pub fn terminals<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::DesiredTerminal>>,
            T::Error: ::std::fmt::Display,
        {
            self.terminals = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for terminals: {e}"));
            self
        }
        pub fn workers<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::DesiredWorker>>,
            T::Error: ::std::fmt::Display,
        {
            self.workers = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for workers: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<DesiredState> for super::DesiredState {
        type Error = super::error::ConversionError;
        fn try_from(
            value: DesiredState,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                generation: value.generation?,
                mesh_config: value.mesh_config?,
                observed_boot_id: value.observed_boot_id?,
                terminals: value.terminals?,
                workers: value.workers?,
            })
        }
    }
    impl ::std::convert::From<super::DesiredState> for DesiredState {
        fn from(value: super::DesiredState) -> Self {
            Self {
                generation: Ok(value.generation),
                mesh_config: Ok(value.mesh_config),
                observed_boot_id: Ok(value.observed_boot_id),
                terminals: Ok(value.terminals),
                workers: Ok(value.workers),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct DesiredTerminal {
        persistence: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        session_id: ::std::result::Result<::std::string::String, ::std::string::String>,
    }
    impl ::std::default::Default for DesiredTerminal {
        fn default() -> Self {
            Self {
                persistence: Ok(Default::default()),
                session_id: Err("no value supplied for session_id".to_string()),
            }
        }
    }
    impl DesiredTerminal {
        pub fn persistence<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.persistence = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for persistence: {e}"));
            self
        }
        pub fn session_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.session_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for session_id: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<DesiredTerminal> for super::DesiredTerminal {
        type Error = super::error::ConversionError;
        fn try_from(
            value: DesiredTerminal,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                persistence: value.persistence?,
                session_id: value.session_id?,
            })
        }
    }
    impl ::std::convert::From<super::DesiredTerminal> for DesiredTerminal {
        fn from(value: super::DesiredTerminal) -> Self {
            Self {
                persistence: Ok(value.persistence),
                session_id: Ok(value.session_id),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct DesiredWorker {
        config: ::std::result::Result<
            ::std::option::Option<::serde_json::Value>,
            ::std::string::String,
        >,
        id: ::std::result::Result<::std::string::String, ::std::string::String>,
        kind: ::std::result::Result<::std::string::String, ::std::string::String>,
    }
    impl ::std::default::Default for DesiredWorker {
        fn default() -> Self {
            Self {
                config: Ok(Default::default()),
                id: Err("no value supplied for id".to_string()),
                kind: Err("no value supplied for kind".to_string()),
            }
        }
    }
    impl DesiredWorker {
        pub fn config<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::serde_json::Value>>,
            T::Error: ::std::fmt::Display,
        {
            self.config = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for config: {e}"));
            self
        }
        pub fn id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for id: {e}"));
            self
        }
        pub fn kind<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.kind = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for kind: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<DesiredWorker> for super::DesiredWorker {
        type Error = super::error::ConversionError;
        fn try_from(
            value: DesiredWorker,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                config: value.config?,
                id: value.id?,
                kind: value.kind?,
            })
        }
    }
    impl ::std::convert::From<super::DesiredWorker> for DesiredWorker {
        fn from(value: super::DesiredWorker) -> Self {
            Self {
                config: Ok(value.config),
                id: Ok(value.id),
                kind: Ok(value.kind),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct DiagnosticLogDeltaV1 {
        cursor: ::std::result::Result<super::DiagnosticCursorV1, ::std::string::String>,
        dropped_since_previous:
            ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        records: ::std::result::Result<::std::vec::Vec<super::LogRecordV1>, ::std::string::String>,
        transport_truncated_records: ::std::result::Result<
            ::std::option::Option<super::LogSafeIntegerV1>,
            ::std::string::String,
        >,
        v: ::std::result::Result<super::LogSchemaVersionV1, ::std::string::String>,
    }
    impl ::std::default::Default for DiagnosticLogDeltaV1 {
        fn default() -> Self {
            Self {
                cursor: Err("no value supplied for cursor".to_string()),
                dropped_since_previous: Err(
                    "no value supplied for dropped_since_previous".to_string()
                ),
                records: Err("no value supplied for records".to_string()),
                transport_truncated_records: Ok(Default::default()),
                v: Err("no value supplied for v".to_string()),
            }
        }
    }
    impl DiagnosticLogDeltaV1 {
        pub fn cursor<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::DiagnosticCursorV1>,
            T::Error: ::std::fmt::Display,
        {
            self.cursor = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for cursor: {e}"));
            self
        }
        pub fn dropped_since_previous<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.dropped_since_previous = value.try_into().map_err(|e| {
                format!("error converting supplied value for dropped_since_previous: {e}")
            });
            self
        }
        pub fn records<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::LogRecordV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.records = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for records: {e}"));
            self
        }
        pub fn transport_truncated_records<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogSafeIntegerV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.transport_truncated_records = value.try_into().map_err(|e| {
                format!("error converting supplied value for transport_truncated_records: {e}")
            });
            self
        }
        pub fn v<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSchemaVersionV1>,
            T::Error: ::std::fmt::Display,
        {
            self.v = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for v: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<DiagnosticLogDeltaV1> for super::DiagnosticLogDeltaV1 {
        type Error = super::error::ConversionError;
        fn try_from(
            value: DiagnosticLogDeltaV1,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                cursor: value.cursor?,
                dropped_since_previous: value.dropped_since_previous?,
                records: value.records?,
                transport_truncated_records: value.transport_truncated_records?,
                v: value.v?,
            })
        }
    }
    impl ::std::convert::From<super::DiagnosticLogDeltaV1> for DiagnosticLogDeltaV1 {
        fn from(value: super::DiagnosticLogDeltaV1) -> Self {
            Self {
                cursor: Ok(value.cursor),
                dropped_since_previous: Ok(value.dropped_since_previous),
                records: Ok(value.records),
                transport_truncated_records: Ok(value.transport_truncated_records),
                v: Ok(value.v),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct DiagnosticLogSnapshotV1 {
        dropped_before: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        history: ::std::result::Result<
            ::std::option::Option<super::DiagnosticLogSnapshotV1History>,
            ::std::string::String,
        >,
        next_cursor: ::std::result::Result<super::DiagnosticCursorV1, ::std::string::String>,
        producers: ::std::result::Result<
            ::std::vec::Vec<super::DiagnosticProducerStateV1>,
            ::std::string::String,
        >,
        records: ::std::result::Result<::std::vec::Vec<super::LogRecordV1>, ::std::string::String>,
        transport_truncated_records: ::std::result::Result<
            ::std::option::Option<super::LogSafeIntegerV1>,
            ::std::string::String,
        >,
        v: ::std::result::Result<super::LogSchemaVersionV1, ::std::string::String>,
    }
    impl ::std::default::Default for DiagnosticLogSnapshotV1 {
        fn default() -> Self {
            Self {
                dropped_before: Err("no value supplied for dropped_before".to_string()),
                history: Ok(Default::default()),
                next_cursor: Err("no value supplied for next_cursor".to_string()),
                producers: Err("no value supplied for producers".to_string()),
                records: Err("no value supplied for records".to_string()),
                transport_truncated_records: Ok(Default::default()),
                v: Err("no value supplied for v".to_string()),
            }
        }
    }
    impl DiagnosticLogSnapshotV1 {
        pub fn dropped_before<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.dropped_before = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for dropped_before: {e}"));
            self
        }
        pub fn history<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<
                ::std::option::Option<super::DiagnosticLogSnapshotV1History>,
            >,
            T::Error: ::std::fmt::Display,
        {
            self.history = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for history: {e}"));
            self
        }
        pub fn next_cursor<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::DiagnosticCursorV1>,
            T::Error: ::std::fmt::Display,
        {
            self.next_cursor = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for next_cursor: {e}"));
            self
        }
        pub fn producers<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::DiagnosticProducerStateV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.producers = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for producers: {e}"));
            self
        }
        pub fn records<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::LogRecordV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.records = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for records: {e}"));
            self
        }
        pub fn transport_truncated_records<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogSafeIntegerV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.transport_truncated_records = value.try_into().map_err(|e| {
                format!("error converting supplied value for transport_truncated_records: {e}")
            });
            self
        }
        pub fn v<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSchemaVersionV1>,
            T::Error: ::std::fmt::Display,
        {
            self.v = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for v: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<DiagnosticLogSnapshotV1> for super::DiagnosticLogSnapshotV1 {
        type Error = super::error::ConversionError;
        fn try_from(
            value: DiagnosticLogSnapshotV1,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                dropped_before: value.dropped_before?,
                history: value.history?,
                next_cursor: value.next_cursor?,
                producers: value.producers?,
                records: value.records?,
                transport_truncated_records: value.transport_truncated_records?,
                v: value.v?,
            })
        }
    }
    impl ::std::convert::From<super::DiagnosticLogSnapshotV1> for DiagnosticLogSnapshotV1 {
        fn from(value: super::DiagnosticLogSnapshotV1) -> Self {
            Self {
                dropped_before: Ok(value.dropped_before),
                history: Ok(value.history),
                next_cursor: Ok(value.next_cursor),
                producers: Ok(value.producers),
                records: Ok(value.records),
                transport_truncated_records: Ok(value.transport_truncated_records),
                v: Ok(value.v),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct DiagnosticLogSnapshotV1History {
        parse_failures: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        scanned_bytes: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        scanned_segments: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        skipped_unsafe_segments:
            ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        truncated: ::std::result::Result<bool, ::std::string::String>,
    }
    impl ::std::default::Default for DiagnosticLogSnapshotV1History {
        fn default() -> Self {
            Self {
                parse_failures: Err("no value supplied for parse_failures".to_string()),
                scanned_bytes: Err("no value supplied for scanned_bytes".to_string()),
                scanned_segments: Err("no value supplied for scanned_segments".to_string()),
                skipped_unsafe_segments: Err(
                    "no value supplied for skipped_unsafe_segments".to_string()
                ),
                truncated: Err("no value supplied for truncated".to_string()),
            }
        }
    }
    impl DiagnosticLogSnapshotV1History {
        pub fn parse_failures<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.parse_failures = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for parse_failures: {e}"));
            self
        }
        pub fn scanned_bytes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.scanned_bytes = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for scanned_bytes: {e}"));
            self
        }
        pub fn scanned_segments<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.scanned_segments = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for scanned_segments: {e}"));
            self
        }
        pub fn skipped_unsafe_segments<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.skipped_unsafe_segments = value.try_into().map_err(|e| {
                format!("error converting supplied value for skipped_unsafe_segments: {e}")
            });
            self
        }
        pub fn truncated<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<bool>,
            T::Error: ::std::fmt::Display,
        {
            self.truncated = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for truncated: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<DiagnosticLogSnapshotV1History>
        for super::DiagnosticLogSnapshotV1History
    {
        type Error = super::error::ConversionError;
        fn try_from(
            value: DiagnosticLogSnapshotV1History,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                parse_failures: value.parse_failures?,
                scanned_bytes: value.scanned_bytes?,
                scanned_segments: value.scanned_segments?,
                skipped_unsafe_segments: value.skipped_unsafe_segments?,
                truncated: value.truncated?,
            })
        }
    }
    impl ::std::convert::From<super::DiagnosticLogSnapshotV1History>
        for DiagnosticLogSnapshotV1History
    {
        fn from(value: super::DiagnosticLogSnapshotV1History) -> Self {
            Self {
                parse_failures: Ok(value.parse_failures),
                scanned_bytes: Ok(value.scanned_bytes),
                scanned_segments: Ok(value.scanned_segments),
                skipped_unsafe_segments: Ok(value.skipped_unsafe_segments),
                truncated: Ok(value.truncated),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct DiagnosticProducerStateV1 {
        boot_id: ::std::result::Result<super::LogBoundedIdentityV1, ::std::string::String>,
        dropped_before: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        health: ::std::result::Result<super::LoggingHealthV1, ::std::string::String>,
        instance_id: ::std::result::Result<super::LogBoundedIdentityV1, ::std::string::String>,
        newest_cursor: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        oldest_cursor: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        producer_id: ::std::result::Result<super::LogBoundedIdentityV1, ::std::string::String>,
        service: ::std::result::Result<super::LogServiceV1, ::std::string::String>,
        stream: ::std::result::Result<super::LogStreamV1, ::std::string::String>,
    }
    impl ::std::default::Default for DiagnosticProducerStateV1 {
        fn default() -> Self {
            Self {
                boot_id: Err("no value supplied for boot_id".to_string()),
                dropped_before: Err("no value supplied for dropped_before".to_string()),
                health: Err("no value supplied for health".to_string()),
                instance_id: Err("no value supplied for instance_id".to_string()),
                newest_cursor: Err("no value supplied for newest_cursor".to_string()),
                oldest_cursor: Err("no value supplied for oldest_cursor".to_string()),
                producer_id: Err("no value supplied for producer_id".to_string()),
                service: Err("no value supplied for service".to_string()),
                stream: Err("no value supplied for stream".to_string()),
            }
        }
    }
    impl DiagnosticProducerStateV1 {
        pub fn boot_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogBoundedIdentityV1>,
            T::Error: ::std::fmt::Display,
        {
            self.boot_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for boot_id: {e}"));
            self
        }
        pub fn dropped_before<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.dropped_before = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for dropped_before: {e}"));
            self
        }
        pub fn health<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LoggingHealthV1>,
            T::Error: ::std::fmt::Display,
        {
            self.health = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for health: {e}"));
            self
        }
        pub fn instance_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogBoundedIdentityV1>,
            T::Error: ::std::fmt::Display,
        {
            self.instance_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for instance_id: {e}"));
            self
        }
        pub fn newest_cursor<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.newest_cursor = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for newest_cursor: {e}"));
            self
        }
        pub fn oldest_cursor<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.oldest_cursor = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for oldest_cursor: {e}"));
            self
        }
        pub fn producer_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogBoundedIdentityV1>,
            T::Error: ::std::fmt::Display,
        {
            self.producer_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for producer_id: {e}"));
            self
        }
        pub fn service<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogServiceV1>,
            T::Error: ::std::fmt::Display,
        {
            self.service = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for service: {e}"));
            self
        }
        pub fn stream<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogStreamV1>,
            T::Error: ::std::fmt::Display,
        {
            self.stream = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for stream: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<DiagnosticProducerStateV1> for super::DiagnosticProducerStateV1 {
        type Error = super::error::ConversionError;
        fn try_from(
            value: DiagnosticProducerStateV1,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                boot_id: value.boot_id?,
                dropped_before: value.dropped_before?,
                health: value.health?,
                instance_id: value.instance_id?,
                newest_cursor: value.newest_cursor?,
                oldest_cursor: value.oldest_cursor?,
                producer_id: value.producer_id?,
                service: value.service?,
                stream: value.stream?,
            })
        }
    }
    impl ::std::convert::From<super::DiagnosticProducerStateV1> for DiagnosticProducerStateV1 {
        fn from(value: super::DiagnosticProducerStateV1) -> Self {
            Self {
                boot_id: Ok(value.boot_id),
                dropped_before: Ok(value.dropped_before),
                health: Ok(value.health),
                instance_id: Ok(value.instance_id),
                newest_cursor: Ok(value.newest_cursor),
                oldest_cursor: Ok(value.oldest_cursor),
                producer_id: Ok(value.producer_id),
                service: Ok(value.service),
                stream: Ok(value.stream),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct ErrorData {
        details: ::std::result::Result<
            ::std::option::Option<::serde_json::Value>,
            ::std::string::String,
        >,
        kind: ::std::result::Result<super::ErrorKind, ::std::string::String>,
        retryable: ::std::result::Result<bool, ::std::string::String>,
    }
    impl ::std::default::Default for ErrorData {
        fn default() -> Self {
            Self {
                details: Ok(Default::default()),
                kind: Err("no value supplied for kind".to_string()),
                retryable: Err("no value supplied for retryable".to_string()),
            }
        }
    }
    impl ErrorData {
        pub fn details<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::serde_json::Value>>,
            T::Error: ::std::fmt::Display,
        {
            self.details = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for details: {e}"));
            self
        }
        pub fn kind<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::ErrorKind>,
            T::Error: ::std::fmt::Display,
        {
            self.kind = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for kind: {e}"));
            self
        }
        pub fn retryable<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<bool>,
            T::Error: ::std::fmt::Display,
        {
            self.retryable = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for retryable: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<ErrorData> for super::ErrorData {
        type Error = super::error::ConversionError;
        fn try_from(
            value: ErrorData,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                details: value.details?,
                kind: value.kind?,
                retryable: value.retryable?,
            })
        }
    }
    impl ::std::convert::From<super::ErrorData> for ErrorData {
        fn from(value: super::ErrorData) -> Self {
            Self {
                details: Ok(value.details),
                kind: Ok(value.kind),
                retryable: Ok(value.retryable),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct FreewayAdmitRow {
        device_id: ::std::result::Result<super::FreewayAdmitRowDeviceId, ::std::string::String>,
        role: ::std::result::Result<super::FreewayAdmitRowRole, ::std::string::String>,
    }
    impl ::std::default::Default for FreewayAdmitRow {
        fn default() -> Self {
            Self {
                device_id: Err("no value supplied for device_id".to_string()),
                role: Err("no value supplied for role".to_string()),
            }
        }
    }
    impl FreewayAdmitRow {
        pub fn device_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::FreewayAdmitRowDeviceId>,
            T::Error: ::std::fmt::Display,
        {
            self.device_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for device_id: {e}"));
            self
        }
        pub fn role<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::FreewayAdmitRowRole>,
            T::Error: ::std::fmt::Display,
        {
            self.role = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for role: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<FreewayAdmitRow> for super::FreewayAdmitRow {
        type Error = super::error::ConversionError;
        fn try_from(
            value: FreewayAdmitRow,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                device_id: value.device_id?,
                role: value.role?,
            })
        }
    }
    impl ::std::convert::From<super::FreewayAdmitRow> for FreewayAdmitRow {
        fn from(value: super::FreewayAdmitRow) -> Self {
            Self {
                device_id: Ok(value.device_id),
                role: Ok(value.role),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct FreewayDeclareParams {
        admit:
            ::std::result::Result<::std::vec::Vec<super::FreewayAdmitRow>, ::std::string::String>,
        device_id:
            ::std::result::Result<super::FreewayDeclareParamsDeviceId, ::std::string::String>,
        doors: ::std::result::Result<super::FreewayDoors, ::std::string::String>,
        exposure: ::std::result::Result<super::FreewayExposure, ::std::string::String>,
    }
    impl ::std::default::Default for FreewayDeclareParams {
        fn default() -> Self {
            Self {
                admit: Err("no value supplied for admit".to_string()),
                device_id: Err("no value supplied for device_id".to_string()),
                doors: Err("no value supplied for doors".to_string()),
                exposure: Err("no value supplied for exposure".to_string()),
            }
        }
    }
    impl FreewayDeclareParams {
        pub fn admit<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::FreewayAdmitRow>>,
            T::Error: ::std::fmt::Display,
        {
            self.admit = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for admit: {e}"));
            self
        }
        pub fn device_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::FreewayDeclareParamsDeviceId>,
            T::Error: ::std::fmt::Display,
        {
            self.device_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for device_id: {e}"));
            self
        }
        pub fn doors<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::FreewayDoors>,
            T::Error: ::std::fmt::Display,
        {
            self.doors = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for doors: {e}"));
            self
        }
        pub fn exposure<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::FreewayExposure>,
            T::Error: ::std::fmt::Display,
        {
            self.exposure = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for exposure: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<FreewayDeclareParams> for super::FreewayDeclareParams {
        type Error = super::error::ConversionError;
        fn try_from(
            value: FreewayDeclareParams,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                admit: value.admit?,
                device_id: value.device_id?,
                doors: value.doors?,
                exposure: value.exposure?,
            })
        }
    }
    impl ::std::convert::From<super::FreewayDeclareParams> for FreewayDeclareParams {
        fn from(value: super::FreewayDeclareParams) -> Self {
            Self {
                admit: Ok(value.admit),
                device_id: Ok(value.device_id),
                doors: Ok(value.doors),
                exposure: Ok(value.exposure),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct FreewayDoors {
        blob: ::std::result::Result<
            ::std::option::Option<super::FreewayDoorsBlob>,
            ::std::string::String,
        >,
        files: ::std::result::Result<
            ::std::option::Option<super::FreewayDoorsFiles>,
            ::std::string::String,
        >,
        index: ::std::result::Result<
            ::std::option::Option<super::FreewayDoorsIndex>,
            ::std::string::String,
        >,
        product: ::std::result::Result<
            ::std::option::Option<super::FreewayDoorsProduct>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for FreewayDoors {
        fn default() -> Self {
            Self {
                blob: Ok(Default::default()),
                files: Ok(Default::default()),
                index: Ok(Default::default()),
                product: Ok(Default::default()),
            }
        }
    }
    impl FreewayDoors {
        pub fn blob<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::FreewayDoorsBlob>>,
            T::Error: ::std::fmt::Display,
        {
            self.blob = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for blob: {e}"));
            self
        }
        pub fn files<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::FreewayDoorsFiles>>,
            T::Error: ::std::fmt::Display,
        {
            self.files = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for files: {e}"));
            self
        }
        pub fn index<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::FreewayDoorsIndex>>,
            T::Error: ::std::fmt::Display,
        {
            self.index = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for index: {e}"));
            self
        }
        pub fn product<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::FreewayDoorsProduct>>,
            T::Error: ::std::fmt::Display,
        {
            self.product = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for product: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<FreewayDoors> for super::FreewayDoors {
        type Error = super::error::ConversionError;
        fn try_from(
            value: FreewayDoors,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                blob: value.blob?,
                files: value.files?,
                index: value.index?,
                product: value.product?,
            })
        }
    }
    impl ::std::convert::From<super::FreewayDoors> for FreewayDoors {
        fn from(value: super::FreewayDoors) -> Self {
            Self {
                blob: Ok(value.blob),
                files: Ok(value.files),
                index: Ok(value.index),
                product: Ok(value.product),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct FreewayExposure {
        terminals: ::std::result::Result<bool, ::std::string::String>,
    }
    impl ::std::default::Default for FreewayExposure {
        fn default() -> Self {
            Self {
                terminals: Err("no value supplied for terminals".to_string()),
            }
        }
    }
    impl FreewayExposure {
        pub fn terminals<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<bool>,
            T::Error: ::std::fmt::Display,
        {
            self.terminals = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for terminals: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<FreewayExposure> for super::FreewayExposure {
        type Error = super::error::ConversionError;
        fn try_from(
            value: FreewayExposure,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                terminals: value.terminals?,
            })
        }
    }
    impl ::std::convert::From<super::FreewayExposure> for FreewayExposure {
        fn from(value: super::FreewayExposure) -> Self {
            Self {
                terminals: Ok(value.terminals),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct FreewayJoinRow {
        at: ::std::result::Result<u64, ::std::string::String>,
        client_id: ::std::result::Result<super::FreewayJoinRowClientId, ::std::string::String>,
        cursor: ::std::result::Result<::std::num::NonZeroU64, ::std::string::String>,
        kind: ::std::result::Result<super::FreewayJoinRowKind, ::std::string::String>,
        rights: ::std::result::Result<
            ::std::vec::Vec<super::FreewayJoinRowRightsItem>,
            ::std::string::String,
        >,
        session_id: ::std::result::Result<super::FreewayJoinRowSessionId, ::std::string::String>,
    }
    impl ::std::default::Default for FreewayJoinRow {
        fn default() -> Self {
            Self {
                at: Err("no value supplied for at".to_string()),
                client_id: Err("no value supplied for client_id".to_string()),
                cursor: Err("no value supplied for cursor".to_string()),
                kind: Err("no value supplied for kind".to_string()),
                rights: Err("no value supplied for rights".to_string()),
                session_id: Err("no value supplied for session_id".to_string()),
            }
        }
    }
    impl FreewayJoinRow {
        pub fn at<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.at = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for at: {e}"));
            self
        }
        pub fn client_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::FreewayJoinRowClientId>,
            T::Error: ::std::fmt::Display,
        {
            self.client_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for client_id: {e}"));
            self
        }
        pub fn cursor<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::num::NonZeroU64>,
            T::Error: ::std::fmt::Display,
        {
            self.cursor = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for cursor: {e}"));
            self
        }
        pub fn kind<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::FreewayJoinRowKind>,
            T::Error: ::std::fmt::Display,
        {
            self.kind = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for kind: {e}"));
            self
        }
        pub fn rights<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::FreewayJoinRowRightsItem>>,
            T::Error: ::std::fmt::Display,
        {
            self.rights = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for rights: {e}"));
            self
        }
        pub fn session_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::FreewayJoinRowSessionId>,
            T::Error: ::std::fmt::Display,
        {
            self.session_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for session_id: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<FreewayJoinRow> for super::FreewayJoinRow {
        type Error = super::error::ConversionError;
        fn try_from(
            value: FreewayJoinRow,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                at: value.at?,
                client_id: value.client_id?,
                cursor: value.cursor?,
                kind: value.kind?,
                rights: value.rights?,
                session_id: value.session_id?,
            })
        }
    }
    impl ::std::convert::From<super::FreewayJoinRow> for FreewayJoinRow {
        fn from(value: super::FreewayJoinRow) -> Self {
            Self {
                at: Ok(value.at),
                client_id: Ok(value.client_id),
                cursor: Ok(value.cursor),
                kind: Ok(value.kind),
                rights: Ok(value.rights),
                session_id: Ok(value.session_id),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct FreewayJoinsAckParams {
        through: ::std::result::Result<u64, ::std::string::String>,
    }
    impl ::std::default::Default for FreewayJoinsAckParams {
        fn default() -> Self {
            Self {
                through: Err("no value supplied for through".to_string()),
            }
        }
    }
    impl FreewayJoinsAckParams {
        pub fn through<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.through = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for through: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<FreewayJoinsAckParams> for super::FreewayJoinsAckParams {
        type Error = super::error::ConversionError;
        fn try_from(
            value: FreewayJoinsAckParams,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                through: value.through?,
            })
        }
    }
    impl ::std::convert::From<super::FreewayJoinsAckParams> for FreewayJoinsAckParams {
        fn from(value: super::FreewayJoinsAckParams) -> Self {
            Self {
                through: Ok(value.through),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct FreewayJoinsFrame {
        dropped: ::std::result::Result<u64, ::std::string::String>,
        floor_boot_id:
            ::std::result::Result<super::FreewayJoinsFrameFloorBootId, ::std::string::String>,
        rows: ::std::result::Result<::std::vec::Vec<super::FreewayJoinRow>, ::std::string::String>,
    }
    impl ::std::default::Default for FreewayJoinsFrame {
        fn default() -> Self {
            Self {
                dropped: Err("no value supplied for dropped".to_string()),
                floor_boot_id: Err("no value supplied for floor_boot_id".to_string()),
                rows: Err("no value supplied for rows".to_string()),
            }
        }
    }
    impl FreewayJoinsFrame {
        pub fn dropped<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.dropped = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for dropped: {e}"));
            self
        }
        pub fn floor_boot_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::FreewayJoinsFrameFloorBootId>,
            T::Error: ::std::fmt::Display,
        {
            self.floor_boot_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for floor_boot_id: {e}"));
            self
        }
        pub fn rows<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::FreewayJoinRow>>,
            T::Error: ::std::fmt::Display,
        {
            self.rows = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for rows: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<FreewayJoinsFrame> for super::FreewayJoinsFrame {
        type Error = super::error::ConversionError;
        fn try_from(
            value: FreewayJoinsFrame,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                dropped: value.dropped?,
                floor_boot_id: value.floor_boot_id?,
                rows: value.rows?,
            })
        }
    }
    impl ::std::convert::From<super::FreewayJoinsFrame> for FreewayJoinsFrame {
        fn from(value: super::FreewayJoinsFrame) -> Self {
            Self {
                dropped: Ok(value.dropped),
                floor_boot_id: Ok(value.floor_boot_id),
                rows: Ok(value.rows),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct FreewayLinkRow {
        connection_type: ::std::result::Result<
            ::std::option::Option<super::FreewayLinkRowConnectionType>,
            ::std::string::String,
        >,
        device_id: ::std::result::Result<super::FreewayLinkRowDeviceId, ::std::string::String>,
        rtt_ms: ::std::result::Result<::std::option::Option<f64>, ::std::string::String>,
        state: ::std::result::Result<super::FreewayLinkState, ::std::string::String>,
    }
    impl ::std::default::Default for FreewayLinkRow {
        fn default() -> Self {
            Self {
                connection_type: Ok(Default::default()),
                device_id: Err("no value supplied for device_id".to_string()),
                rtt_ms: Ok(Default::default()),
                state: Err("no value supplied for state".to_string()),
            }
        }
    }
    impl FreewayLinkRow {
        pub fn connection_type<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::FreewayLinkRowConnectionType>>,
            T::Error: ::std::fmt::Display,
        {
            self.connection_type = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for connection_type: {e}"));
            self
        }
        pub fn device_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::FreewayLinkRowDeviceId>,
            T::Error: ::std::fmt::Display,
        {
            self.device_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for device_id: {e}"));
            self
        }
        pub fn rtt_ms<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<f64>>,
            T::Error: ::std::fmt::Display,
        {
            self.rtt_ms = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for rtt_ms: {e}"));
            self
        }
        pub fn state<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::FreewayLinkState>,
            T::Error: ::std::fmt::Display,
        {
            self.state = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for state: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<FreewayLinkRow> for super::FreewayLinkRow {
        type Error = super::error::ConversionError;
        fn try_from(
            value: FreewayLinkRow,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                connection_type: value.connection_type?,
                device_id: value.device_id?,
                rtt_ms: value.rtt_ms?,
                state: value.state?,
            })
        }
    }
    impl ::std::convert::From<super::FreewayLinkRow> for FreewayLinkRow {
        fn from(value: super::FreewayLinkRow) -> Self {
            Self {
                connection_type: Ok(value.connection_type),
                device_id: Ok(value.device_id),
                rtt_ms: Ok(value.rtt_ms),
                state: Ok(value.state),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct FreewayRevokeParams {
        client_id: ::std::result::Result<
            ::std::option::Option<super::FreewayRevokeParamsClientId>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for FreewayRevokeParams {
        fn default() -> Self {
            Self {
                client_id: Ok(Default::default()),
            }
        }
    }
    impl FreewayRevokeParams {
        pub fn client_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::FreewayRevokeParamsClientId>>,
            T::Error: ::std::fmt::Display,
        {
            self.client_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for client_id: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<FreewayRevokeParams> for super::FreewayRevokeParams {
        type Error = super::error::ConversionError;
        fn try_from(
            value: FreewayRevokeParams,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                client_id: value.client_id?,
            })
        }
    }
    impl ::std::convert::From<super::FreewayRevokeParams> for FreewayRevokeParams {
        fn from(value: super::FreewayRevokeParams) -> Self {
            Self {
                client_id: Ok(value.client_id),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct FreewayRevokeResult {
        closed: ::std::result::Result<u64, ::std::string::String>,
    }
    impl ::std::default::Default for FreewayRevokeResult {
        fn default() -> Self {
            Self {
                closed: Err("no value supplied for closed".to_string()),
            }
        }
    }
    impl FreewayRevokeResult {
        pub fn closed<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.closed = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for closed: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<FreewayRevokeResult> for super::FreewayRevokeResult {
        type Error = super::error::ConversionError;
        fn try_from(
            value: FreewayRevokeResult,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                closed: value.closed?,
            })
        }
    }
    impl ::std::convert::From<super::FreewayRevokeResult> for FreewayRevokeResult {
        fn from(value: super::FreewayRevokeResult) -> Self {
            Self {
                closed: Ok(value.closed),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct FreewayState {
        floor_boot_id: ::std::result::Result<super::FreewayStateFloorBootId, ::std::string::String>,
        freeway_key_hex: ::std::result::Result<
            ::std::option::Option<super::FreewayStateFreewayKeyHex>,
            ::std::string::String,
        >,
        host_boot_id: ::std::result::Result<
            ::std::option::Option<super::FreewayStateHostBootId>,
            ::std::string::String,
        >,
        key_generation: ::std::result::Result<::std::option::Option<u64>, ::std::string::String>,
        links: ::std::result::Result<::std::vec::Vec<super::FreewayLinkRow>, ::std::string::String>,
        local_secret: ::std::result::Result<
            ::std::option::Option<super::FreewayStateLocalSecret>,
            ::std::string::String,
        >,
        path_secret: ::std::result::Result<
            ::std::option::Option<super::FreewayStatePathSecret>,
            ::std::string::String,
        >,
        port: ::std::result::Result<
            ::std::option::Option<::std::num::NonZeroU64>,
            ::std::string::String,
        >,
        revision: ::std::result::Result<u64, ::std::string::String>,
        up: ::std::result::Result<bool, ::std::string::String>,
    }
    impl ::std::default::Default for FreewayState {
        fn default() -> Self {
            Self {
                floor_boot_id: Err("no value supplied for floor_boot_id".to_string()),
                freeway_key_hex: Ok(Default::default()),
                host_boot_id: Ok(Default::default()),
                key_generation: Ok(Default::default()),
                links: Err("no value supplied for links".to_string()),
                local_secret: Ok(Default::default()),
                path_secret: Ok(Default::default()),
                port: Ok(Default::default()),
                revision: Err("no value supplied for revision".to_string()),
                up: Err("no value supplied for up".to_string()),
            }
        }
    }
    impl FreewayState {
        pub fn floor_boot_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::FreewayStateFloorBootId>,
            T::Error: ::std::fmt::Display,
        {
            self.floor_boot_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for floor_boot_id: {e}"));
            self
        }
        pub fn freeway_key_hex<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::FreewayStateFreewayKeyHex>>,
            T::Error: ::std::fmt::Display,
        {
            self.freeway_key_hex = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for freeway_key_hex: {e}"));
            self
        }
        pub fn host_boot_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::FreewayStateHostBootId>>,
            T::Error: ::std::fmt::Display,
        {
            self.host_boot_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for host_boot_id: {e}"));
            self
        }
        pub fn key_generation<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<u64>>,
            T::Error: ::std::fmt::Display,
        {
            self.key_generation = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for key_generation: {e}"));
            self
        }
        pub fn links<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::FreewayLinkRow>>,
            T::Error: ::std::fmt::Display,
        {
            self.links = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for links: {e}"));
            self
        }
        pub fn local_secret<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::FreewayStateLocalSecret>>,
            T::Error: ::std::fmt::Display,
        {
            self.local_secret = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for local_secret: {e}"));
            self
        }
        pub fn path_secret<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::FreewayStatePathSecret>>,
            T::Error: ::std::fmt::Display,
        {
            self.path_secret = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for path_secret: {e}"));
            self
        }
        pub fn port<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::num::NonZeroU64>>,
            T::Error: ::std::fmt::Display,
        {
            self.port = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for port: {e}"));
            self
        }
        pub fn revision<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.revision = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for revision: {e}"));
            self
        }
        pub fn up<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<bool>,
            T::Error: ::std::fmt::Display,
        {
            self.up = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for up: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<FreewayState> for super::FreewayState {
        type Error = super::error::ConversionError;
        fn try_from(
            value: FreewayState,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                floor_boot_id: value.floor_boot_id?,
                freeway_key_hex: value.freeway_key_hex?,
                host_boot_id: value.host_boot_id?,
                key_generation: value.key_generation?,
                links: value.links?,
                local_secret: value.local_secret?,
                path_secret: value.path_secret?,
                port: value.port?,
                revision: value.revision?,
                up: value.up?,
            })
        }
    }
    impl ::std::convert::From<super::FreewayState> for FreewayState {
        fn from(value: super::FreewayState) -> Self {
            Self {
                floor_boot_id: Ok(value.floor_boot_id),
                freeway_key_hex: Ok(value.freeway_key_hex),
                host_boot_id: Ok(value.host_boot_id),
                key_generation: Ok(value.key_generation),
                links: Ok(value.links),
                local_secret: Ok(value.local_secret),
                path_secret: Ok(value.path_secret),
                port: Ok(value.port),
                revision: Ok(value.revision),
                up: Ok(value.up),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct Hello {
        client_kind: ::std::result::Result<super::ClientKind, ::std::string::String>,
        contracts_version: ::std::result::Result<super::SemverString, ::std::string::String>,
        credential: ::std::result::Result<
            ::std::option::Option<super::HelloCredential>,
            ::std::string::String,
        >,
        device_id: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        min_compatible: ::std::result::Result<super::SemverString, ::std::string::String>,
        user_id: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for Hello {
        fn default() -> Self {
            Self {
                client_kind: Err("no value supplied for client_kind".to_string()),
                contracts_version: Err("no value supplied for contracts_version".to_string()),
                credential: Ok(Default::default()),
                device_id: Ok(Default::default()),
                min_compatible: Err("no value supplied for min_compatible".to_string()),
                user_id: Ok(Default::default()),
            }
        }
    }
    impl Hello {
        pub fn client_kind<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::ClientKind>,
            T::Error: ::std::fmt::Display,
        {
            self.client_kind = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for client_kind: {e}"));
            self
        }
        pub fn contracts_version<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::SemverString>,
            T::Error: ::std::fmt::Display,
        {
            self.contracts_version = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for contracts_version: {e}"));
            self
        }
        pub fn credential<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::HelloCredential>>,
            T::Error: ::std::fmt::Display,
        {
            self.credential = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for credential: {e}"));
            self
        }
        pub fn device_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.device_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for device_id: {e}"));
            self
        }
        pub fn min_compatible<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::SemverString>,
            T::Error: ::std::fmt::Display,
        {
            self.min_compatible = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for min_compatible: {e}"));
            self
        }
        pub fn user_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.user_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for user_id: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<Hello> for super::Hello {
        type Error = super::error::ConversionError;
        fn try_from(value: Hello) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                client_kind: value.client_kind?,
                contracts_version: value.contracts_version?,
                credential: value.credential?,
                device_id: value.device_id?,
                min_compatible: value.min_compatible?,
                user_id: value.user_id?,
            })
        }
    }
    impl ::std::convert::From<super::Hello> for Hello {
        fn from(value: super::Hello) -> Self {
            Self {
                client_kind: Ok(value.client_kind),
                contracts_version: Ok(value.contracts_version),
                credential: Ok(value.credential),
                device_id: Ok(value.device_id),
                min_compatible: Ok(value.min_compatible),
                user_id: Ok(value.user_id),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct HelloAck {
        contracts_version: ::std::result::Result<super::SemverString, ::std::string::String>,
        device_id: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        granted_scopes:
            ::std::result::Result<::std::vec::Vec<::std::string::String>, ::std::string::String>,
        last_exit: ::std::result::Result<
            ::std::option::Option<super::NativeLastExit>,
            ::std::string::String,
        >,
        last_manager: ::std::result::Result<
            ::std::option::Option<super::NativeLastManager>,
            ::std::string::String,
        >,
        marks: ::std::result::Result<
            ::std::collections::HashMap<::std::string::String, u64>,
            ::std::string::String,
        >,
        native_build: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        pid: ::std::result::Result<
            ::std::option::Option<::std::num::NonZeroU64>,
            ::std::string::String,
        >,
        server_kind: ::std::result::Result<super::ServerKind, ::std::string::String>,
        server_mac: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        started_for: ::std::result::Result<
            ::std::vec::Vec<super::TerminalStartedForEntry>,
            ::std::string::String,
        >,
        terminal: ::std::result::Result<
            ::std::option::Option<super::TerminalEndpoints>,
            ::std::string::String,
        >,
        terminal_mesh: ::std::result::Result<::std::option::Option<bool>, ::std::string::String>,
        terminal_routes: ::std::result::Result<
            ::std::option::Option<super::TerminalRouteSnapshot>,
            ::std::string::String,
        >,
        user_id: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for HelloAck {
        fn default() -> Self {
            Self {
                contracts_version: Err("no value supplied for contracts_version".to_string()),
                device_id: Ok(Default::default()),
                granted_scopes: Err("no value supplied for granted_scopes".to_string()),
                last_exit: Ok(Default::default()),
                last_manager: Ok(Default::default()),
                marks: Ok(Default::default()),
                native_build: Ok(Default::default()),
                pid: Ok(Default::default()),
                server_kind: Err("no value supplied for server_kind".to_string()),
                server_mac: Ok(Default::default()),
                started_for: Ok(Default::default()),
                terminal: Ok(Default::default()),
                terminal_mesh: Ok(Default::default()),
                terminal_routes: Ok(Default::default()),
                user_id: Ok(Default::default()),
            }
        }
    }
    impl HelloAck {
        pub fn contracts_version<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::SemverString>,
            T::Error: ::std::fmt::Display,
        {
            self.contracts_version = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for contracts_version: {e}"));
            self
        }
        pub fn device_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.device_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for device_id: {e}"));
            self
        }
        pub fn granted_scopes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.granted_scopes = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for granted_scopes: {e}"));
            self
        }
        pub fn last_exit<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::NativeLastExit>>,
            T::Error: ::std::fmt::Display,
        {
            self.last_exit = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for last_exit: {e}"));
            self
        }
        pub fn last_manager<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::NativeLastManager>>,
            T::Error: ::std::fmt::Display,
        {
            self.last_manager = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for last_manager: {e}"));
            self
        }
        pub fn marks<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::collections::HashMap<::std::string::String, u64>>,
            T::Error: ::std::fmt::Display,
        {
            self.marks = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for marks: {e}"));
            self
        }
        pub fn native_build<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.native_build = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for native_build: {e}"));
            self
        }
        pub fn pid<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::num::NonZeroU64>>,
            T::Error: ::std::fmt::Display,
        {
            self.pid = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for pid: {e}"));
            self
        }
        pub fn server_kind<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::ServerKind>,
            T::Error: ::std::fmt::Display,
        {
            self.server_kind = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for server_kind: {e}"));
            self
        }
        pub fn server_mac<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.server_mac = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for server_mac: {e}"));
            self
        }
        pub fn started_for<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::TerminalStartedForEntry>>,
            T::Error: ::std::fmt::Display,
        {
            self.started_for = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for started_for: {e}"));
            self
        }
        pub fn terminal<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::TerminalEndpoints>>,
            T::Error: ::std::fmt::Display,
        {
            self.terminal = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for terminal: {e}"));
            self
        }
        pub fn terminal_mesh<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<bool>>,
            T::Error: ::std::fmt::Display,
        {
            self.terminal_mesh = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for terminal_mesh: {e}"));
            self
        }
        pub fn terminal_routes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::TerminalRouteSnapshot>>,
            T::Error: ::std::fmt::Display,
        {
            self.terminal_routes = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for terminal_routes: {e}"));
            self
        }
        pub fn user_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.user_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for user_id: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<HelloAck> for super::HelloAck {
        type Error = super::error::ConversionError;
        fn try_from(value: HelloAck) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                contracts_version: value.contracts_version?,
                device_id: value.device_id?,
                granted_scopes: value.granted_scopes?,
                last_exit: value.last_exit?,
                last_manager: value.last_manager?,
                marks: value.marks?,
                native_build: value.native_build?,
                pid: value.pid?,
                server_kind: value.server_kind?,
                server_mac: value.server_mac?,
                started_for: value.started_for?,
                terminal: value.terminal?,
                terminal_mesh: value.terminal_mesh?,
                terminal_routes: value.terminal_routes?,
                user_id: value.user_id?,
            })
        }
    }
    impl ::std::convert::From<super::HelloAck> for HelloAck {
        fn from(value: super::HelloAck) -> Self {
            Self {
                contracts_version: Ok(value.contracts_version),
                device_id: Ok(value.device_id),
                granted_scopes: Ok(value.granted_scopes),
                last_exit: Ok(value.last_exit),
                last_manager: Ok(value.last_manager),
                marks: Ok(value.marks),
                native_build: Ok(value.native_build),
                pid: Ok(value.pid),
                server_kind: Ok(value.server_kind),
                server_mac: Ok(value.server_mac),
                started_for: Ok(value.started_for),
                terminal: Ok(value.terminal),
                terminal_mesh: Ok(value.terminal_mesh),
                terminal_routes: Ok(value.terminal_routes),
                user_id: Ok(value.user_id),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct LogErrorV1 {
        causes: ::std::result::Result<::std::vec::Vec<super::LogErrorV1>, ::std::string::String>,
        code: ::std::result::Result<
            ::std::option::Option<super::LogErrorV1Code>,
            ::std::string::String,
        >,
        message: ::std::result::Result<super::LogErrorV1Message, ::std::string::String>,
        stack: ::std::result::Result<
            ::std::option::Option<super::LogErrorV1Stack>,
            ::std::string::String,
        >,
        type_: ::std::result::Result<super::LogErrorV1Type, ::std::string::String>,
    }
    impl ::std::default::Default for LogErrorV1 {
        fn default() -> Self {
            Self {
                causes: Ok(Default::default()),
                code: Ok(Default::default()),
                message: Err("no value supplied for message".to_string()),
                stack: Ok(Default::default()),
                type_: Err("no value supplied for type_".to_string()),
            }
        }
    }
    impl LogErrorV1 {
        pub fn causes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::LogErrorV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.causes = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for causes: {e}"));
            self
        }
        pub fn code<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogErrorV1Code>>,
            T::Error: ::std::fmt::Display,
        {
            self.code = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for code: {e}"));
            self
        }
        pub fn message<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogErrorV1Message>,
            T::Error: ::std::fmt::Display,
        {
            self.message = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for message: {e}"));
            self
        }
        pub fn stack<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogErrorV1Stack>>,
            T::Error: ::std::fmt::Display,
        {
            self.stack = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for stack: {e}"));
            self
        }
        pub fn type_<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogErrorV1Type>,
            T::Error: ::std::fmt::Display,
        {
            self.type_ = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for type_: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<LogErrorV1> for super::LogErrorV1 {
        type Error = super::error::ConversionError;
        fn try_from(
            value: LogErrorV1,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                causes: value.causes?,
                code: value.code?,
                message: value.message?,
                stack: value.stack?,
                type_: value.type_?,
            })
        }
    }
    impl ::std::convert::From<super::LogErrorV1> for LogErrorV1 {
        fn from(value: super::LogErrorV1) -> Self {
            Self {
                causes: Ok(value.causes),
                code: Ok(value.code),
                message: Ok(value.message),
                stack: Ok(value.stack),
                type_: Ok(value.type_),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct LogRecordV1 {
        attrs: ::std::result::Result<
            ::std::option::Option<super::LogAttributesV1>,
            ::std::string::String,
        >,
        boot_id: ::std::result::Result<super::LogBoundedIdentityV1, ::std::string::String>,
        component: ::std::result::Result<super::LogRecordV1Component, ::std::string::String>,
        device_id: ::std::result::Result<
            ::std::option::Option<super::LogBoundedIdentityV1>,
            ::std::string::String,
        >,
        doc_id: ::std::result::Result<
            ::std::option::Option<super::LogBoundedIdentityV1>,
            ::std::string::String,
        >,
        err: ::std::result::Result<::std::option::Option<super::LogErrorV1>, ::std::string::String>,
        event: ::std::result::Result<super::LogRecordV1Event, ::std::string::String>,
        instance_id: ::std::result::Result<super::LogBoundedIdentityV1, ::std::string::String>,
        level: ::std::result::Result<super::LogLevelV1, ::std::string::String>,
        msg: ::std::result::Result<super::LogRecordV1Msg, ::std::string::String>,
        observed_time: ::std::result::Result<
            ::std::option::Option<super::LogSafeIntegerV1>,
            ::std::string::String,
        >,
        operation_id: ::std::result::Result<
            ::std::option::Option<super::LogBoundedIdentityV1>,
            ::std::string::String,
        >,
        pid: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        plugin: ::std::result::Result<
            ::std::option::Option<super::PluginLogProvenanceV1>,
            ::std::string::String,
        >,
        request_id: ::std::result::Result<
            ::std::option::Option<super::LogBoundedIdentityV1>,
            ::std::string::String,
        >,
        role: ::std::result::Result<super::LogRoleV1, ::std::string::String>,
        seq: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        service: ::std::result::Result<super::LogServiceV1, ::std::string::String>,
        session_id: ::std::result::Result<
            ::std::option::Option<super::LogBoundedIdentityV1>,
            ::std::string::String,
        >,
        severity: ::std::result::Result<super::LogSeverityV1, ::std::string::String>,
        span_id: ::std::result::Result<
            ::std::option::Option<super::LogBoundedIdentityV1>,
            ::std::string::String,
        >,
        time: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        trace_id: ::std::result::Result<
            ::std::option::Option<super::LogBoundedIdentityV1>,
            ::std::string::String,
        >,
        truncation: ::std::result::Result<
            ::std::option::Option<super::LogTruncationV1>,
            ::std::string::String,
        >,
        v: ::std::result::Result<super::LogSchemaVersionV1, ::std::string::String>,
        window_id: ::std::result::Result<
            ::std::option::Option<super::LogBoundedIdentityV1>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for LogRecordV1 {
        fn default() -> Self {
            Self {
                attrs: Ok(Default::default()),
                boot_id: Err("no value supplied for boot_id".to_string()),
                component: Err("no value supplied for component".to_string()),
                device_id: Ok(Default::default()),
                doc_id: Ok(Default::default()),
                err: Ok(Default::default()),
                event: Err("no value supplied for event".to_string()),
                instance_id: Err("no value supplied for instance_id".to_string()),
                level: Err("no value supplied for level".to_string()),
                msg: Err("no value supplied for msg".to_string()),
                observed_time: Ok(Default::default()),
                operation_id: Ok(Default::default()),
                pid: Err("no value supplied for pid".to_string()),
                plugin: Ok(Default::default()),
                request_id: Ok(Default::default()),
                role: Err("no value supplied for role".to_string()),
                seq: Err("no value supplied for seq".to_string()),
                service: Err("no value supplied for service".to_string()),
                session_id: Ok(Default::default()),
                severity: Err("no value supplied for severity".to_string()),
                span_id: Ok(Default::default()),
                time: Err("no value supplied for time".to_string()),
                trace_id: Ok(Default::default()),
                truncation: Ok(Default::default()),
                v: Err("no value supplied for v".to_string()),
                window_id: Ok(Default::default()),
            }
        }
    }
    impl LogRecordV1 {
        pub fn attrs<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogAttributesV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.attrs = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for attrs: {e}"));
            self
        }
        pub fn boot_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogBoundedIdentityV1>,
            T::Error: ::std::fmt::Display,
        {
            self.boot_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for boot_id: {e}"));
            self
        }
        pub fn component<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogRecordV1Component>,
            T::Error: ::std::fmt::Display,
        {
            self.component = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for component: {e}"));
            self
        }
        pub fn device_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogBoundedIdentityV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.device_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for device_id: {e}"));
            self
        }
        pub fn doc_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogBoundedIdentityV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.doc_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for doc_id: {e}"));
            self
        }
        pub fn err<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogErrorV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.err = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for err: {e}"));
            self
        }
        pub fn event<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogRecordV1Event>,
            T::Error: ::std::fmt::Display,
        {
            self.event = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for event: {e}"));
            self
        }
        pub fn instance_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogBoundedIdentityV1>,
            T::Error: ::std::fmt::Display,
        {
            self.instance_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for instance_id: {e}"));
            self
        }
        pub fn level<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogLevelV1>,
            T::Error: ::std::fmt::Display,
        {
            self.level = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for level: {e}"));
            self
        }
        pub fn msg<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogRecordV1Msg>,
            T::Error: ::std::fmt::Display,
        {
            self.msg = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for msg: {e}"));
            self
        }
        pub fn observed_time<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogSafeIntegerV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.observed_time = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for observed_time: {e}"));
            self
        }
        pub fn operation_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogBoundedIdentityV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.operation_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for operation_id: {e}"));
            self
        }
        pub fn pid<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.pid = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for pid: {e}"));
            self
        }
        pub fn plugin<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::PluginLogProvenanceV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.plugin = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for plugin: {e}"));
            self
        }
        pub fn request_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogBoundedIdentityV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.request_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for request_id: {e}"));
            self
        }
        pub fn role<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogRoleV1>,
            T::Error: ::std::fmt::Display,
        {
            self.role = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for role: {e}"));
            self
        }
        pub fn seq<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.seq = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for seq: {e}"));
            self
        }
        pub fn service<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogServiceV1>,
            T::Error: ::std::fmt::Display,
        {
            self.service = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for service: {e}"));
            self
        }
        pub fn session_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogBoundedIdentityV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.session_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for session_id: {e}"));
            self
        }
        pub fn severity<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSeverityV1>,
            T::Error: ::std::fmt::Display,
        {
            self.severity = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for severity: {e}"));
            self
        }
        pub fn span_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogBoundedIdentityV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.span_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for span_id: {e}"));
            self
        }
        pub fn time<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.time = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for time: {e}"));
            self
        }
        pub fn trace_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogBoundedIdentityV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.trace_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for trace_id: {e}"));
            self
        }
        pub fn truncation<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogTruncationV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.truncation = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for truncation: {e}"));
            self
        }
        pub fn v<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSchemaVersionV1>,
            T::Error: ::std::fmt::Display,
        {
            self.v = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for v: {e}"));
            self
        }
        pub fn window_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogBoundedIdentityV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.window_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for window_id: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<LogRecordV1> for super::LogRecordV1 {
        type Error = super::error::ConversionError;
        fn try_from(
            value: LogRecordV1,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                attrs: value.attrs?,
                boot_id: value.boot_id?,
                component: value.component?,
                device_id: value.device_id?,
                doc_id: value.doc_id?,
                err: value.err?,
                event: value.event?,
                instance_id: value.instance_id?,
                level: value.level?,
                msg: value.msg?,
                observed_time: value.observed_time?,
                operation_id: value.operation_id?,
                pid: value.pid?,
                plugin: value.plugin?,
                request_id: value.request_id?,
                role: value.role?,
                seq: value.seq?,
                service: value.service?,
                session_id: value.session_id?,
                severity: value.severity?,
                span_id: value.span_id?,
                time: value.time?,
                trace_id: value.trace_id?,
                truncation: value.truncation?,
                v: value.v?,
                window_id: value.window_id?,
            })
        }
    }
    impl ::std::convert::From<super::LogRecordV1> for LogRecordV1 {
        fn from(value: super::LogRecordV1) -> Self {
            Self {
                attrs: Ok(value.attrs),
                boot_id: Ok(value.boot_id),
                component: Ok(value.component),
                device_id: Ok(value.device_id),
                doc_id: Ok(value.doc_id),
                err: Ok(value.err),
                event: Ok(value.event),
                instance_id: Ok(value.instance_id),
                level: Ok(value.level),
                msg: Ok(value.msg),
                observed_time: Ok(value.observed_time),
                operation_id: Ok(value.operation_id),
                pid: Ok(value.pid),
                plugin: Ok(value.plugin),
                request_id: Ok(value.request_id),
                role: Ok(value.role),
                seq: Ok(value.seq),
                service: Ok(value.service),
                session_id: Ok(value.session_id),
                severity: Ok(value.severity),
                span_id: Ok(value.span_id),
                time: Ok(value.time),
                trace_id: Ok(value.trace_id),
                truncation: Ok(value.truncation),
                v: Ok(value.v),
                window_id: Ok(value.window_id),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct LogTruncationV1 {
        dropped_bytes: ::std::result::Result<
            ::std::option::Option<super::LogSafeIntegerV1>,
            ::std::string::String,
        >,
        dropped_items: ::std::result::Result<
            ::std::option::Option<super::LogSafeIntegerV1>,
            ::std::string::String,
        >,
        fields: ::std::result::Result<
            ::std::vec::Vec<super::LogTruncationV1FieldsItem>,
            ::std::string::String,
        >,
        original_bytes: ::std::result::Result<
            ::std::option::Option<super::LogSafeIntegerV1>,
            ::std::string::String,
        >,
        original_items: ::std::result::Result<
            ::std::option::Option<super::LogSafeIntegerV1>,
            ::std::string::String,
        >,
        reasons: ::std::result::Result<
            ::std::vec::Vec<super::LogTruncationReasonV1>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for LogTruncationV1 {
        fn default() -> Self {
            Self {
                dropped_bytes: Ok(Default::default()),
                dropped_items: Ok(Default::default()),
                fields: Ok(Default::default()),
                original_bytes: Ok(Default::default()),
                original_items: Ok(Default::default()),
                reasons: Err("no value supplied for reasons".to_string()),
            }
        }
    }
    impl LogTruncationV1 {
        pub fn dropped_bytes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogSafeIntegerV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.dropped_bytes = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for dropped_bytes: {e}"));
            self
        }
        pub fn dropped_items<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogSafeIntegerV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.dropped_items = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for dropped_items: {e}"));
            self
        }
        pub fn fields<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::LogTruncationV1FieldsItem>>,
            T::Error: ::std::fmt::Display,
        {
            self.fields = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for fields: {e}"));
            self
        }
        pub fn original_bytes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogSafeIntegerV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.original_bytes = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for original_bytes: {e}"));
            self
        }
        pub fn original_items<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogSafeIntegerV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.original_items = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for original_items: {e}"));
            self
        }
        pub fn reasons<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::LogTruncationReasonV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.reasons = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for reasons: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<LogTruncationV1> for super::LogTruncationV1 {
        type Error = super::error::ConversionError;
        fn try_from(
            value: LogTruncationV1,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                dropped_bytes: value.dropped_bytes?,
                dropped_items: value.dropped_items?,
                fields: value.fields?,
                original_bytes: value.original_bytes?,
                original_items: value.original_items?,
                reasons: value.reasons?,
            })
        }
    }
    impl ::std::convert::From<super::LogTruncationV1> for LogTruncationV1 {
        fn from(value: super::LogTruncationV1) -> Self {
            Self {
                dropped_bytes: Ok(value.dropped_bytes),
                dropped_items: Ok(value.dropped_items),
                fields: Ok(value.fields),
                original_bytes: Ok(value.original_bytes),
                original_items: Ok(value.original_items),
                reasons: Ok(value.reasons),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct LoggingBufferHealthV1 {
        bytes: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        capacity_bytes: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        capacity_records: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        high_water_bytes: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        high_water_records: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        records: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
    }
    impl ::std::default::Default for LoggingBufferHealthV1 {
        fn default() -> Self {
            Self {
                bytes: Err("no value supplied for bytes".to_string()),
                capacity_bytes: Err("no value supplied for capacity_bytes".to_string()),
                capacity_records: Err("no value supplied for capacity_records".to_string()),
                high_water_bytes: Err("no value supplied for high_water_bytes".to_string()),
                high_water_records: Err("no value supplied for high_water_records".to_string()),
                records: Err("no value supplied for records".to_string()),
            }
        }
    }
    impl LoggingBufferHealthV1 {
        pub fn bytes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.bytes = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for bytes: {e}"));
            self
        }
        pub fn capacity_bytes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.capacity_bytes = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for capacity_bytes: {e}"));
            self
        }
        pub fn capacity_records<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.capacity_records = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for capacity_records: {e}"));
            self
        }
        pub fn high_water_bytes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.high_water_bytes = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for high_water_bytes: {e}"));
            self
        }
        pub fn high_water_records<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.high_water_records = value.try_into().map_err(|e| {
                format!("error converting supplied value for high_water_records: {e}")
            });
            self
        }
        pub fn records<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.records = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for records: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<LoggingBufferHealthV1> for super::LoggingBufferHealthV1 {
        type Error = super::error::ConversionError;
        fn try_from(
            value: LoggingBufferHealthV1,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                bytes: value.bytes?,
                capacity_bytes: value.capacity_bytes?,
                capacity_records: value.capacity_records?,
                high_water_bytes: value.high_water_bytes?,
                high_water_records: value.high_water_records?,
                records: value.records?,
            })
        }
    }
    impl ::std::convert::From<super::LoggingBufferHealthV1> for LoggingBufferHealthV1 {
        fn from(value: super::LoggingBufferHealthV1) -> Self {
            Self {
                bytes: Ok(value.bytes),
                capacity_bytes: Ok(value.capacity_bytes),
                capacity_records: Ok(value.capacity_records),
                high_water_bytes: Ok(value.high_water_bytes),
                high_water_records: Ok(value.high_water_records),
                records: Ok(value.records),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct LoggingCountersV1 {
        accepted: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        bytes_written: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        cleanup_deletions: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        dropped_debug: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        dropped_error: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        dropped_info: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        dropped_trace: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        dropped_warn: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        emergency_fallbacks: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        rejected: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        rotations: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        truncated: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
    }
    impl ::std::default::Default for LoggingCountersV1 {
        fn default() -> Self {
            Self {
                accepted: Err("no value supplied for accepted".to_string()),
                bytes_written: Err("no value supplied for bytes_written".to_string()),
                cleanup_deletions: Err("no value supplied for cleanup_deletions".to_string()),
                dropped_debug: Err("no value supplied for dropped_debug".to_string()),
                dropped_error: Err("no value supplied for dropped_error".to_string()),
                dropped_info: Err("no value supplied for dropped_info".to_string()),
                dropped_trace: Err("no value supplied for dropped_trace".to_string()),
                dropped_warn: Err("no value supplied for dropped_warn".to_string()),
                emergency_fallbacks: Err("no value supplied for emergency_fallbacks".to_string()),
                rejected: Err("no value supplied for rejected".to_string()),
                rotations: Err("no value supplied for rotations".to_string()),
                truncated: Err("no value supplied for truncated".to_string()),
            }
        }
    }
    impl LoggingCountersV1 {
        pub fn accepted<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.accepted = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for accepted: {e}"));
            self
        }
        pub fn bytes_written<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.bytes_written = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for bytes_written: {e}"));
            self
        }
        pub fn cleanup_deletions<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.cleanup_deletions = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for cleanup_deletions: {e}"));
            self
        }
        pub fn dropped_debug<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.dropped_debug = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for dropped_debug: {e}"));
            self
        }
        pub fn dropped_error<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.dropped_error = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for dropped_error: {e}"));
            self
        }
        pub fn dropped_info<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.dropped_info = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for dropped_info: {e}"));
            self
        }
        pub fn dropped_trace<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.dropped_trace = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for dropped_trace: {e}"));
            self
        }
        pub fn dropped_warn<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.dropped_warn = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for dropped_warn: {e}"));
            self
        }
        pub fn emergency_fallbacks<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.emergency_fallbacks = value.try_into().map_err(|e| {
                format!("error converting supplied value for emergency_fallbacks: {e}")
            });
            self
        }
        pub fn rejected<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.rejected = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for rejected: {e}"));
            self
        }
        pub fn rotations<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.rotations = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for rotations: {e}"));
            self
        }
        pub fn truncated<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.truncated = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for truncated: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<LoggingCountersV1> for super::LoggingCountersV1 {
        type Error = super::error::ConversionError;
        fn try_from(
            value: LoggingCountersV1,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                accepted: value.accepted?,
                bytes_written: value.bytes_written?,
                cleanup_deletions: value.cleanup_deletions?,
                dropped_debug: value.dropped_debug?,
                dropped_error: value.dropped_error?,
                dropped_info: value.dropped_info?,
                dropped_trace: value.dropped_trace?,
                dropped_warn: value.dropped_warn?,
                emergency_fallbacks: value.emergency_fallbacks?,
                rejected: value.rejected?,
                rotations: value.rotations?,
                truncated: value.truncated?,
            })
        }
    }
    impl ::std::convert::From<super::LoggingCountersV1> for LoggingCountersV1 {
        fn from(value: super::LoggingCountersV1) -> Self {
            Self {
                accepted: Ok(value.accepted),
                bytes_written: Ok(value.bytes_written),
                cleanup_deletions: Ok(value.cleanup_deletions),
                dropped_debug: Ok(value.dropped_debug),
                dropped_error: Ok(value.dropped_error),
                dropped_info: Ok(value.dropped_info),
                dropped_trace: Ok(value.dropped_trace),
                dropped_warn: Ok(value.dropped_warn),
                emergency_fallbacks: Ok(value.emergency_fallbacks),
                rejected: Ok(value.rejected),
                rotations: Ok(value.rotations),
                truncated: Ok(value.truncated),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct LoggingFailureV1 {
        kind: ::std::result::Result<super::LoggingFailureV1Kind, ::std::string::String>,
        message: ::std::result::Result<super::LoggingFailureV1Message, ::std::string::String>,
        time: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
    }
    impl ::std::default::Default for LoggingFailureV1 {
        fn default() -> Self {
            Self {
                kind: Err("no value supplied for kind".to_string()),
                message: Err("no value supplied for message".to_string()),
                time: Err("no value supplied for time".to_string()),
            }
        }
    }
    impl LoggingFailureV1 {
        pub fn kind<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LoggingFailureV1Kind>,
            T::Error: ::std::fmt::Display,
        {
            self.kind = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for kind: {e}"));
            self
        }
        pub fn message<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LoggingFailureV1Message>,
            T::Error: ::std::fmt::Display,
        {
            self.message = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for message: {e}"));
            self
        }
        pub fn time<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.time = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for time: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<LoggingFailureV1> for super::LoggingFailureV1 {
        type Error = super::error::ConversionError;
        fn try_from(
            value: LoggingFailureV1,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                kind: value.kind?,
                message: value.message?,
                time: value.time?,
            })
        }
    }
    impl ::std::convert::From<super::LoggingFailureV1> for LoggingFailureV1 {
        fn from(value: super::LoggingFailureV1) -> Self {
            Self {
                kind: Ok(value.kind),
                message: Ok(value.message),
                time: Ok(value.time),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct LoggingHealthV1 {
        active_lease_count: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        active_segment_bytes: ::std::result::Result<super::LogSafeIntegerV1, ::std::string::String>,
        boot_id: ::std::result::Result<super::LogBoundedIdentityV1, ::std::string::String>,
        counters: ::std::result::Result<super::LoggingCountersV1, ::std::string::String>,
        current_level: ::std::result::Result<super::LogLevelNameV1, ::std::string::String>,
        instance_id: ::std::result::Result<super::LogBoundedIdentityV1, ::std::string::String>,
        last_failure: ::std::result::Result<
            ::std::option::Option<super::LoggingFailureV1>,
            ::std::string::String,
        >,
        last_write_at: ::std::result::Result<
            ::std::option::Option<super::LogSafeIntegerV1>,
            ::std::string::String,
        >,
        queue: ::std::result::Result<super::LoggingBufferHealthV1, ::std::string::String>,
        ring: ::std::result::Result<super::LoggingBufferHealthV1, ::std::string::String>,
        service: ::std::result::Result<super::LogServiceV1, ::std::string::String>,
        stream: ::std::result::Result<super::LogStreamV1, ::std::string::String>,
        v: ::std::result::Result<super::LogSchemaVersionV1, ::std::string::String>,
        writer_state: ::std::result::Result<super::LoggingWriterStateV1, ::std::string::String>,
    }
    impl ::std::default::Default for LoggingHealthV1 {
        fn default() -> Self {
            Self {
                active_lease_count: Err("no value supplied for active_lease_count".to_string()),
                active_segment_bytes: Err("no value supplied for active_segment_bytes".to_string()),
                boot_id: Err("no value supplied for boot_id".to_string()),
                counters: Err("no value supplied for counters".to_string()),
                current_level: Err("no value supplied for current_level".to_string()),
                instance_id: Err("no value supplied for instance_id".to_string()),
                last_failure: Ok(Default::default()),
                last_write_at: Ok(Default::default()),
                queue: Err("no value supplied for queue".to_string()),
                ring: Err("no value supplied for ring".to_string()),
                service: Err("no value supplied for service".to_string()),
                stream: Err("no value supplied for stream".to_string()),
                v: Err("no value supplied for v".to_string()),
                writer_state: Err("no value supplied for writer_state".to_string()),
            }
        }
    }
    impl LoggingHealthV1 {
        pub fn active_lease_count<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.active_lease_count = value.try_into().map_err(|e| {
                format!("error converting supplied value for active_lease_count: {e}")
            });
            self
        }
        pub fn active_segment_bytes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSafeIntegerV1>,
            T::Error: ::std::fmt::Display,
        {
            self.active_segment_bytes = value.try_into().map_err(|e| {
                format!("error converting supplied value for active_segment_bytes: {e}")
            });
            self
        }
        pub fn boot_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogBoundedIdentityV1>,
            T::Error: ::std::fmt::Display,
        {
            self.boot_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for boot_id: {e}"));
            self
        }
        pub fn counters<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LoggingCountersV1>,
            T::Error: ::std::fmt::Display,
        {
            self.counters = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for counters: {e}"));
            self
        }
        pub fn current_level<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogLevelNameV1>,
            T::Error: ::std::fmt::Display,
        {
            self.current_level = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for current_level: {e}"));
            self
        }
        pub fn instance_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogBoundedIdentityV1>,
            T::Error: ::std::fmt::Display,
        {
            self.instance_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for instance_id: {e}"));
            self
        }
        pub fn last_failure<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LoggingFailureV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.last_failure = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for last_failure: {e}"));
            self
        }
        pub fn last_write_at<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogSafeIntegerV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.last_write_at = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for last_write_at: {e}"));
            self
        }
        pub fn queue<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LoggingBufferHealthV1>,
            T::Error: ::std::fmt::Display,
        {
            self.queue = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for queue: {e}"));
            self
        }
        pub fn ring<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LoggingBufferHealthV1>,
            T::Error: ::std::fmt::Display,
        {
            self.ring = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for ring: {e}"));
            self
        }
        pub fn service<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogServiceV1>,
            T::Error: ::std::fmt::Display,
        {
            self.service = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for service: {e}"));
            self
        }
        pub fn stream<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogStreamV1>,
            T::Error: ::std::fmt::Display,
        {
            self.stream = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for stream: {e}"));
            self
        }
        pub fn v<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogSchemaVersionV1>,
            T::Error: ::std::fmt::Display,
        {
            self.v = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for v: {e}"));
            self
        }
        pub fn writer_state<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LoggingWriterStateV1>,
            T::Error: ::std::fmt::Display,
        {
            self.writer_state = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for writer_state: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<LoggingHealthV1> for super::LoggingHealthV1 {
        type Error = super::error::ConversionError;
        fn try_from(
            value: LoggingHealthV1,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                active_lease_count: value.active_lease_count?,
                active_segment_bytes: value.active_segment_bytes?,
                boot_id: value.boot_id?,
                counters: value.counters?,
                current_level: value.current_level?,
                instance_id: value.instance_id?,
                last_failure: value.last_failure?,
                last_write_at: value.last_write_at?,
                queue: value.queue?,
                ring: value.ring?,
                service: value.service?,
                stream: value.stream?,
                v: value.v?,
                writer_state: value.writer_state?,
            })
        }
    }
    impl ::std::convert::From<super::LoggingHealthV1> for LoggingHealthV1 {
        fn from(value: super::LoggingHealthV1) -> Self {
            Self {
                active_lease_count: Ok(value.active_lease_count),
                active_segment_bytes: Ok(value.active_segment_bytes),
                boot_id: Ok(value.boot_id),
                counters: Ok(value.counters),
                current_level: Ok(value.current_level),
                instance_id: Ok(value.instance_id),
                last_failure: Ok(value.last_failure),
                last_write_at: Ok(value.last_write_at),
                queue: Ok(value.queue),
                ring: Ok(value.ring),
                service: Ok(value.service),
                stream: Ok(value.stream),
                v: Ok(value.v),
                writer_state: Ok(value.writer_state),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct MeshEgressProxy {
        address: ::std::result::Result<super::MeshEgressLoopbackAddress, ::std::string::String>,
        credential: ::std::result::Result<super::MeshEgressProxyCredential, ::std::string::String>,
        username: ::std::result::Result<super::MeshEgressProxyUsername, ::std::string::String>,
    }
    impl ::std::default::Default for MeshEgressProxy {
        fn default() -> Self {
            Self {
                address: Err("no value supplied for address".to_string()),
                credential: Err("no value supplied for credential".to_string()),
                username: Err("no value supplied for username".to_string()),
            }
        }
    }
    impl MeshEgressProxy {
        pub fn address<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshEgressLoopbackAddress>,
            T::Error: ::std::fmt::Display,
        {
            self.address = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for address: {e}"));
            self
        }
        pub fn credential<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshEgressProxyCredential>,
            T::Error: ::std::fmt::Display,
        {
            self.credential = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for credential: {e}"));
            self
        }
        pub fn username<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshEgressProxyUsername>,
            T::Error: ::std::fmt::Display,
        {
            self.username = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for username: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<MeshEgressProxy> for super::MeshEgressProxy {
        type Error = super::error::ConversionError;
        fn try_from(
            value: MeshEgressProxy,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                address: value.address?,
                credential: value.credential?,
                username: value.username?,
            })
        }
    }
    impl ::std::convert::From<super::MeshEgressProxy> for MeshEgressProxy {
        fn from(value: super::MeshEgressProxy) -> Self {
            Self {
                address: Ok(value.address),
                credential: Ok(value.credential),
                username: Ok(value.username),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct MeshEgressRoute {
        id: ::std::result::Result<super::MeshEgressRouteId, ::std::string::String>,
        listen: ::std::result::Result<super::MeshEgressLoopbackAddress, ::std::string::String>,
        target: ::std::result::Result<super::MeshEgressTarget, ::std::string::String>,
    }
    impl ::std::default::Default for MeshEgressRoute {
        fn default() -> Self {
            Self {
                id: Err("no value supplied for id".to_string()),
                listen: Err("no value supplied for listen".to_string()),
                target: Err("no value supplied for target".to_string()),
            }
        }
    }
    impl MeshEgressRoute {
        pub fn id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshEgressRouteId>,
            T::Error: ::std::fmt::Display,
        {
            self.id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for id: {e}"));
            self
        }
        pub fn listen<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshEgressLoopbackAddress>,
            T::Error: ::std::fmt::Display,
        {
            self.listen = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for listen: {e}"));
            self
        }
        pub fn target<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshEgressTarget>,
            T::Error: ::std::fmt::Display,
        {
            self.target = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for target: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<MeshEgressRoute> for super::MeshEgressRoute {
        type Error = super::error::ConversionError;
        fn try_from(
            value: MeshEgressRoute,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                id: value.id?,
                listen: value.listen?,
                target: value.target?,
            })
        }
    }
    impl ::std::convert::From<super::MeshEgressRoute> for MeshEgressRoute {
        fn from(value: super::MeshEgressRoute) -> Self {
            Self {
                id: Ok(value.id),
                listen: Ok(value.listen),
                target: Ok(value.target),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct MeshEgressRouteAddParams {
        id: ::std::result::Result<super::MeshEgressRouteId, ::std::string::String>,
        login: ::std::result::Result<
            ::std::option::Option<super::MeshEgressRouteAddParamsLogin>,
            ::std::string::String,
        >,
        target: ::std::result::Result<super::MeshEgressTarget, ::std::string::String>,
    }
    impl ::std::default::Default for MeshEgressRouteAddParams {
        fn default() -> Self {
            Self {
                id: Err("no value supplied for id".to_string()),
                login: Ok(Default::default()),
                target: Err("no value supplied for target".to_string()),
            }
        }
    }
    impl MeshEgressRouteAddParams {
        pub fn id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshEgressRouteId>,
            T::Error: ::std::fmt::Display,
        {
            self.id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for id: {e}"));
            self
        }
        pub fn login<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::MeshEgressRouteAddParamsLogin>>,
            T::Error: ::std::fmt::Display,
        {
            self.login = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for login: {e}"));
            self
        }
        pub fn target<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshEgressTarget>,
            T::Error: ::std::fmt::Display,
        {
            self.target = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for target: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<MeshEgressRouteAddParams> for super::MeshEgressRouteAddParams {
        type Error = super::error::ConversionError;
        fn try_from(
            value: MeshEgressRouteAddParams,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                id: value.id?,
                login: value.login?,
                target: value.target?,
            })
        }
    }
    impl ::std::convert::From<super::MeshEgressRouteAddParams> for MeshEgressRouteAddParams {
        fn from(value: super::MeshEgressRouteAddParams) -> Self {
            Self {
                id: Ok(value.id),
                login: Ok(value.login),
                target: Ok(value.target),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct MeshEgressRouteBound {
        boot_id: ::std::result::Result<super::MeshEgressRouteBoundBootId, ::std::string::String>,
        id: ::std::result::Result<super::MeshEgressRouteId, ::std::string::String>,
        listen: ::std::result::Result<super::MeshEgressLoopbackAddress, ::std::string::String>,
        revision: ::std::result::Result<super::MeshEgressRevision, ::std::string::String>,
    }
    impl ::std::default::Default for MeshEgressRouteBound {
        fn default() -> Self {
            Self {
                boot_id: Err("no value supplied for boot_id".to_string()),
                id: Err("no value supplied for id".to_string()),
                listen: Err("no value supplied for listen".to_string()),
                revision: Err("no value supplied for revision".to_string()),
            }
        }
    }
    impl MeshEgressRouteBound {
        pub fn boot_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshEgressRouteBoundBootId>,
            T::Error: ::std::fmt::Display,
        {
            self.boot_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for boot_id: {e}"));
            self
        }
        pub fn id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshEgressRouteId>,
            T::Error: ::std::fmt::Display,
        {
            self.id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for id: {e}"));
            self
        }
        pub fn listen<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshEgressLoopbackAddress>,
            T::Error: ::std::fmt::Display,
        {
            self.listen = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for listen: {e}"));
            self
        }
        pub fn revision<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshEgressRevision>,
            T::Error: ::std::fmt::Display,
        {
            self.revision = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for revision: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<MeshEgressRouteBound> for super::MeshEgressRouteBound {
        type Error = super::error::ConversionError;
        fn try_from(
            value: MeshEgressRouteBound,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                boot_id: value.boot_id?,
                id: value.id?,
                listen: value.listen?,
                revision: value.revision?,
            })
        }
    }
    impl ::std::convert::From<super::MeshEgressRouteBound> for MeshEgressRouteBound {
        fn from(value: super::MeshEgressRouteBound) -> Self {
            Self {
                boot_id: Ok(value.boot_id),
                id: Ok(value.id),
                listen: Ok(value.listen),
                revision: Ok(value.revision),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct MeshEgressRouteRef {
        id: ::std::result::Result<super::MeshEgressRouteId, ::std::string::String>,
    }
    impl ::std::default::Default for MeshEgressRouteRef {
        fn default() -> Self {
            Self {
                id: Err("no value supplied for id".to_string()),
            }
        }
    }
    impl MeshEgressRouteRef {
        pub fn id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshEgressRouteId>,
            T::Error: ::std::fmt::Display,
        {
            self.id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for id: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<MeshEgressRouteRef> for super::MeshEgressRouteRef {
        type Error = super::error::ConversionError;
        fn try_from(
            value: MeshEgressRouteRef,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self { id: value.id? })
        }
    }
    impl ::std::convert::From<super::MeshEgressRouteRef> for MeshEgressRouteRef {
        fn from(value: super::MeshEgressRouteRef) -> Self {
            Self { id: Ok(value.id) }
        }
    }
    #[derive(Clone, Debug)]
    pub struct MeshEgressRouteTable {
        boot_id: ::std::result::Result<super::MeshEgressRouteTableBootId, ::std::string::String>,
        revision: ::std::result::Result<super::MeshEgressRevision, ::std::string::String>,
        routes:
            ::std::result::Result<::std::vec::Vec<super::MeshEgressRoute>, ::std::string::String>,
    }
    impl ::std::default::Default for MeshEgressRouteTable {
        fn default() -> Self {
            Self {
                boot_id: Err("no value supplied for boot_id".to_string()),
                revision: Err("no value supplied for revision".to_string()),
                routes: Err("no value supplied for routes".to_string()),
            }
        }
    }
    impl MeshEgressRouteTable {
        pub fn boot_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshEgressRouteTableBootId>,
            T::Error: ::std::fmt::Display,
        {
            self.boot_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for boot_id: {e}"));
            self
        }
        pub fn revision<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshEgressRevision>,
            T::Error: ::std::fmt::Display,
        {
            self.revision = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for revision: {e}"));
            self
        }
        pub fn routes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::MeshEgressRoute>>,
            T::Error: ::std::fmt::Display,
        {
            self.routes = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for routes: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<MeshEgressRouteTable> for super::MeshEgressRouteTable {
        type Error = super::error::ConversionError;
        fn try_from(
            value: MeshEgressRouteTable,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                boot_id: value.boot_id?,
                revision: value.revision?,
                routes: value.routes?,
            })
        }
    }
    impl ::std::convert::From<super::MeshEgressRouteTable> for MeshEgressRouteTable {
        fn from(value: super::MeshEgressRouteTable) -> Self {
            Self {
                boot_id: Ok(value.boot_id),
                revision: Ok(value.revision),
                routes: Ok(value.routes),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct MeshLaneCloseRequest {
        lane_id: ::std::result::Result<u64, ::std::string::String>,
        reason: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for MeshLaneCloseRequest {
        fn default() -> Self {
            Self {
                lane_id: Err("no value supplied for lane_id".to_string()),
                reason: Ok(Default::default()),
            }
        }
    }
    impl MeshLaneCloseRequest {
        pub fn lane_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.lane_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for lane_id: {e}"));
            self
        }
        pub fn reason<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.reason = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for reason: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<MeshLaneCloseRequest> for super::MeshLaneCloseRequest {
        type Error = super::error::ConversionError;
        fn try_from(
            value: MeshLaneCloseRequest,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                lane_id: value.lane_id?,
                reason: value.reason?,
            })
        }
    }
    impl ::std::convert::From<super::MeshLaneCloseRequest> for MeshLaneCloseRequest {
        fn from(value: super::MeshLaneCloseRequest) -> Self {
            Self {
                lane_id: Ok(value.lane_id),
                reason: Ok(value.reason),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct MeshLaneClosed {
        inbound: ::std::result::Result<::std::option::Option<bool>, ::std::string::String>,
        lane_id: ::std::result::Result<u64, ::std::string::String>,
        reason: ::std::result::Result<::std::string::String, ::std::string::String>,
    }
    impl ::std::default::Default for MeshLaneClosed {
        fn default() -> Self {
            Self {
                inbound: Ok(Default::default()),
                lane_id: Err("no value supplied for lane_id".to_string()),
                reason: Err("no value supplied for reason".to_string()),
            }
        }
    }
    impl MeshLaneClosed {
        pub fn inbound<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<bool>>,
            T::Error: ::std::fmt::Display,
        {
            self.inbound = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for inbound: {e}"));
            self
        }
        pub fn lane_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.lane_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for lane_id: {e}"));
            self
        }
        pub fn reason<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.reason = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for reason: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<MeshLaneClosed> for super::MeshLaneClosed {
        type Error = super::error::ConversionError;
        fn try_from(
            value: MeshLaneClosed,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                inbound: value.inbound?,
                lane_id: value.lane_id?,
                reason: value.reason?,
            })
        }
    }
    impl ::std::convert::From<super::MeshLaneClosed> for MeshLaneClosed {
        fn from(value: super::MeshLaneClosed) -> Self {
            Self {
                inbound: Ok(value.inbound),
                lane_id: Ok(value.lane_id),
                reason: Ok(value.reason),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct MeshLaneOpenRequest {
        class: ::std::result::Result<super::MeshLaneClass, ::std::string::String>,
        doc_id: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        lane_id: ::std::result::Result<u64, ::std::string::String>,
        peer: ::std::result::Result<::std::string::String, ::std::string::String>,
        protocol: ::std::result::Result<super::MeshLaneProtocol, ::std::string::String>,
    }
    impl ::std::default::Default for MeshLaneOpenRequest {
        fn default() -> Self {
            Self {
                class: Err("no value supplied for class".to_string()),
                doc_id: Ok(Default::default()),
                lane_id: Err("no value supplied for lane_id".to_string()),
                peer: Err("no value supplied for peer".to_string()),
                protocol: Err("no value supplied for protocol".to_string()),
            }
        }
    }
    impl MeshLaneOpenRequest {
        pub fn class<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshLaneClass>,
            T::Error: ::std::fmt::Display,
        {
            self.class = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for class: {e}"));
            self
        }
        pub fn doc_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.doc_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for doc_id: {e}"));
            self
        }
        pub fn lane_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.lane_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for lane_id: {e}"));
            self
        }
        pub fn peer<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.peer = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for peer: {e}"));
            self
        }
        pub fn protocol<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshLaneProtocol>,
            T::Error: ::std::fmt::Display,
        {
            self.protocol = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for protocol: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<MeshLaneOpenRequest> for super::MeshLaneOpenRequest {
        type Error = super::error::ConversionError;
        fn try_from(
            value: MeshLaneOpenRequest,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                class: value.class?,
                doc_id: value.doc_id?,
                lane_id: value.lane_id?,
                peer: value.peer?,
                protocol: value.protocol?,
            })
        }
    }
    impl ::std::convert::From<super::MeshLaneOpenRequest> for MeshLaneOpenRequest {
        fn from(value: super::MeshLaneOpenRequest) -> Self {
            Self {
                class: Ok(value.class),
                doc_id: Ok(value.doc_id),
                lane_id: Ok(value.lane_id),
                peer: Ok(value.peer),
                protocol: Ok(value.protocol),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct MeshLanePeerOpened {
        class: ::std::result::Result<super::MeshLaneClass, ::std::string::String>,
        doc_id: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        inbound: ::std::result::Result<bool, ::std::string::String>,
        lane_id: ::std::result::Result<u64, ::std::string::String>,
        peer: ::std::result::Result<::std::string::String, ::std::string::String>,
        protocol: ::std::result::Result<super::MeshLaneProtocol, ::std::string::String>,
        whois: ::std::result::Result<
            ::std::option::Option<super::WhoIsIdentity>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for MeshLanePeerOpened {
        fn default() -> Self {
            Self {
                class: Err("no value supplied for class".to_string()),
                doc_id: Ok(Default::default()),
                inbound: Err("no value supplied for inbound".to_string()),
                lane_id: Err("no value supplied for lane_id".to_string()),
                peer: Err("no value supplied for peer".to_string()),
                protocol: Err("no value supplied for protocol".to_string()),
                whois: Ok(Default::default()),
            }
        }
    }
    impl MeshLanePeerOpened {
        pub fn class<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshLaneClass>,
            T::Error: ::std::fmt::Display,
        {
            self.class = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for class: {e}"));
            self
        }
        pub fn doc_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.doc_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for doc_id: {e}"));
            self
        }
        pub fn inbound<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<bool>,
            T::Error: ::std::fmt::Display,
        {
            self.inbound = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for inbound: {e}"));
            self
        }
        pub fn lane_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.lane_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for lane_id: {e}"));
            self
        }
        pub fn peer<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.peer = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for peer: {e}"));
            self
        }
        pub fn protocol<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshLaneProtocol>,
            T::Error: ::std::fmt::Display,
        {
            self.protocol = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for protocol: {e}"));
            self
        }
        pub fn whois<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::WhoIsIdentity>>,
            T::Error: ::std::fmt::Display,
        {
            self.whois = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for whois: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<MeshLanePeerOpened> for super::MeshLanePeerOpened {
        type Error = super::error::ConversionError;
        fn try_from(
            value: MeshLanePeerOpened,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                class: value.class?,
                doc_id: value.doc_id?,
                inbound: value.inbound?,
                lane_id: value.lane_id?,
                peer: value.peer?,
                protocol: value.protocol?,
                whois: value.whois?,
            })
        }
    }
    impl ::std::convert::From<super::MeshLanePeerOpened> for MeshLanePeerOpened {
        fn from(value: super::MeshLanePeerOpened) -> Self {
            Self {
                class: Ok(value.class),
                doc_id: Ok(value.doc_id),
                inbound: Ok(value.inbound),
                lane_id: Ok(value.lane_id),
                peer: Ok(value.peer),
                protocol: Ok(value.protocol),
                whois: Ok(value.whois),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct MeshNotUpDetails {
        admin_url: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        auth_url: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        failure:
            ::std::result::Result<::std::option::Option<super::MeshFailure>, ::std::string::String>,
        key_expires_at: ::std::result::Result<::std::option::Option<i64>, ::std::string::String>,
        key_expiry_disabled:
            ::std::result::Result<::std::option::Option<bool>, ::std::string::String>,
        machine_name: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        mode: ::std::result::Result<::std::option::Option<super::MeshMode>, ::std::string::String>,
        needs_approval: ::std::result::Result<::std::option::Option<bool>, ::std::string::String>,
        service: ::std::result::Result<::std::string::String, ::std::string::String>,
        state: ::std::result::Result<::std::string::String, ::std::string::String>,
    }
    impl ::std::default::Default for MeshNotUpDetails {
        fn default() -> Self {
            Self {
                admin_url: Ok(Default::default()),
                auth_url: Ok(Default::default()),
                failure: Ok(Default::default()),
                key_expires_at: Ok(Default::default()),
                key_expiry_disabled: Ok(Default::default()),
                machine_name: Ok(Default::default()),
                mode: Ok(Default::default()),
                needs_approval: Ok(Default::default()),
                service: Err("no value supplied for service".to_string()),
                state: Err("no value supplied for state".to_string()),
            }
        }
    }
    impl MeshNotUpDetails {
        pub fn admin_url<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.admin_url = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for admin_url: {e}"));
            self
        }
        pub fn auth_url<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.auth_url = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for auth_url: {e}"));
            self
        }
        pub fn failure<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::MeshFailure>>,
            T::Error: ::std::fmt::Display,
        {
            self.failure = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for failure: {e}"));
            self
        }
        pub fn key_expires_at<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<i64>>,
            T::Error: ::std::fmt::Display,
        {
            self.key_expires_at = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for key_expires_at: {e}"));
            self
        }
        pub fn key_expiry_disabled<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<bool>>,
            T::Error: ::std::fmt::Display,
        {
            self.key_expiry_disabled = value.try_into().map_err(|e| {
                format!("error converting supplied value for key_expiry_disabled: {e}")
            });
            self
        }
        pub fn machine_name<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.machine_name = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for machine_name: {e}"));
            self
        }
        pub fn mode<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::MeshMode>>,
            T::Error: ::std::fmt::Display,
        {
            self.mode = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for mode: {e}"));
            self
        }
        pub fn needs_approval<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<bool>>,
            T::Error: ::std::fmt::Display,
        {
            self.needs_approval = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for needs_approval: {e}"));
            self
        }
        pub fn service<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.service = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for service: {e}"));
            self
        }
        pub fn state<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.state = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for state: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<MeshNotUpDetails> for super::MeshNotUpDetails {
        type Error = super::error::ConversionError;
        fn try_from(
            value: MeshNotUpDetails,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                admin_url: value.admin_url?,
                auth_url: value.auth_url?,
                failure: value.failure?,
                key_expires_at: value.key_expires_at?,
                key_expiry_disabled: value.key_expiry_disabled?,
                machine_name: value.machine_name?,
                mode: value.mode?,
                needs_approval: value.needs_approval?,
                service: value.service?,
                state: value.state?,
            })
        }
    }
    impl ::std::convert::From<super::MeshNotUpDetails> for MeshNotUpDetails {
        fn from(value: super::MeshNotUpDetails) -> Self {
            Self {
                admin_url: Ok(value.admin_url),
                auth_url: Ok(value.auth_url),
                failure: Ok(value.failure),
                key_expires_at: Ok(value.key_expires_at),
                key_expiry_disabled: Ok(value.key_expiry_disabled),
                machine_name: Ok(value.machine_name),
                mode: Ok(value.mode),
                needs_approval: Ok(value.needs_approval),
                service: Ok(value.service),
                state: Ok(value.state),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct MeshRetireResult {
        archived_to: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        retired: ::std::result::Result<bool, ::std::string::String>,
        signed_out: ::std::result::Result<::std::option::Option<bool>, ::std::string::String>,
    }
    impl ::std::default::Default for MeshRetireResult {
        fn default() -> Self {
            Self {
                archived_to: Err("no value supplied for archived_to".to_string()),
                retired: Err("no value supplied for retired".to_string()),
                signed_out: Ok(Default::default()),
            }
        }
    }
    impl MeshRetireResult {
        pub fn archived_to<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.archived_to = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for archived_to: {e}"));
            self
        }
        pub fn retired<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<bool>,
            T::Error: ::std::fmt::Display,
        {
            self.retired = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for retired: {e}"));
            self
        }
        pub fn signed_out<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<bool>>,
            T::Error: ::std::fmt::Display,
        {
            self.signed_out = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for signed_out: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<MeshRetireResult> for super::MeshRetireResult {
        type Error = super::error::ConversionError;
        fn try_from(
            value: MeshRetireResult,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                archived_to: value.archived_to?,
                retired: value.retired?,
                signed_out: value.signed_out?,
            })
        }
    }
    impl ::std::convert::From<super::MeshRetireResult> for MeshRetireResult {
        fn from(value: super::MeshRetireResult) -> Self {
            Self {
                archived_to: Ok(value.archived_to),
                retired: Ok(value.retired),
                signed_out: Ok(value.signed_out),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct MeshSelfIdentity {
        admin_url: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        client_log_upload:
            ::std::result::Result<::std::option::Option<bool>, ::std::string::String>,
        device_id: ::std::result::Result<::std::string::String, ::std::string::String>,
        device_name: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        dns_name: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        ip: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        key_expires_at: ::std::result::Result<::std::option::Option<i64>, ::std::string::String>,
        key_expiry_disabled:
            ::std::result::Result<::std::option::Option<bool>, ::std::string::String>,
        login: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        login_allow:
            ::std::result::Result<::std::vec::Vec<::std::string::String>, ::std::string::String>,
        machine_name: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        mode: ::std::result::Result<::std::option::Option<super::MeshMode>, ::std::string::String>,
        needs_login: ::std::result::Result<::std::option::Option<bool>, ::std::string::String>,
        needs_signature: ::std::result::Result<::std::option::Option<bool>, ::std::string::String>,
        tailscale_id: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        tailscale_version: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for MeshSelfIdentity {
        fn default() -> Self {
            Self {
                admin_url: Ok(Default::default()),
                client_log_upload: Ok(Default::default()),
                device_id: Err("no value supplied for device_id".to_string()),
                device_name: Ok(Default::default()),
                dns_name: Ok(Default::default()),
                ip: Ok(Default::default()),
                key_expires_at: Ok(Default::default()),
                key_expiry_disabled: Ok(Default::default()),
                login: Ok(Default::default()),
                login_allow: Err("no value supplied for login_allow".to_string()),
                machine_name: Ok(Default::default()),
                mode: Ok(Default::default()),
                needs_login: Ok(Default::default()),
                needs_signature: Ok(Default::default()),
                tailscale_id: Ok(Default::default()),
                tailscale_version: Ok(Default::default()),
            }
        }
    }
    impl MeshSelfIdentity {
        pub fn admin_url<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.admin_url = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for admin_url: {e}"));
            self
        }
        pub fn client_log_upload<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<bool>>,
            T::Error: ::std::fmt::Display,
        {
            self.client_log_upload = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for client_log_upload: {e}"));
            self
        }
        pub fn device_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.device_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for device_id: {e}"));
            self
        }
        pub fn device_name<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.device_name = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for device_name: {e}"));
            self
        }
        pub fn dns_name<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.dns_name = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for dns_name: {e}"));
            self
        }
        pub fn ip<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.ip = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for ip: {e}"));
            self
        }
        pub fn key_expires_at<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<i64>>,
            T::Error: ::std::fmt::Display,
        {
            self.key_expires_at = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for key_expires_at: {e}"));
            self
        }
        pub fn key_expiry_disabled<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<bool>>,
            T::Error: ::std::fmt::Display,
        {
            self.key_expiry_disabled = value.try_into().map_err(|e| {
                format!("error converting supplied value for key_expiry_disabled: {e}")
            });
            self
        }
        pub fn login<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.login = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for login: {e}"));
            self
        }
        pub fn login_allow<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.login_allow = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for login_allow: {e}"));
            self
        }
        pub fn machine_name<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.machine_name = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for machine_name: {e}"));
            self
        }
        pub fn mode<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::MeshMode>>,
            T::Error: ::std::fmt::Display,
        {
            self.mode = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for mode: {e}"));
            self
        }
        pub fn needs_login<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<bool>>,
            T::Error: ::std::fmt::Display,
        {
            self.needs_login = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for needs_login: {e}"));
            self
        }
        pub fn needs_signature<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<bool>>,
            T::Error: ::std::fmt::Display,
        {
            self.needs_signature = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for needs_signature: {e}"));
            self
        }
        pub fn tailscale_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.tailscale_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for tailscale_id: {e}"));
            self
        }
        pub fn tailscale_version<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.tailscale_version = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for tailscale_version: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<MeshSelfIdentity> for super::MeshSelfIdentity {
        type Error = super::error::ConversionError;
        fn try_from(
            value: MeshSelfIdentity,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                admin_url: value.admin_url?,
                client_log_upload: value.client_log_upload?,
                device_id: value.device_id?,
                device_name: value.device_name?,
                dns_name: value.dns_name?,
                ip: value.ip?,
                key_expires_at: value.key_expires_at?,
                key_expiry_disabled: value.key_expiry_disabled?,
                login: value.login?,
                login_allow: value.login_allow?,
                machine_name: value.machine_name?,
                mode: value.mode?,
                needs_login: value.needs_login?,
                needs_signature: value.needs_signature?,
                tailscale_id: value.tailscale_id?,
                tailscale_version: value.tailscale_version?,
            })
        }
    }
    impl ::std::convert::From<super::MeshSelfIdentity> for MeshSelfIdentity {
        fn from(value: super::MeshSelfIdentity) -> Self {
            Self {
                admin_url: Ok(value.admin_url),
                client_log_upload: Ok(value.client_log_upload),
                device_id: Ok(value.device_id),
                device_name: Ok(value.device_name),
                dns_name: Ok(value.dns_name),
                ip: Ok(value.ip),
                key_expires_at: Ok(value.key_expires_at),
                key_expiry_disabled: Ok(value.key_expiry_disabled),
                login: Ok(value.login),
                login_allow: Ok(value.login_allow),
                machine_name: Ok(value.machine_name),
                mode: Ok(value.mode),
                needs_login: Ok(value.needs_login),
                needs_signature: Ok(value.needs_signature),
                tailscale_id: Ok(value.tailscale_id),
                tailscale_version: Ok(value.tailscale_version),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct MeshStartParams {
        auth_key: ::std::result::Result<
            ::std::option::Option<super::MeshStartParamsAuthKey>,
            ::std::string::String,
        >,
        client_log_upload:
            ::std::result::Result<::std::option::Option<bool>, ::std::string::String>,
        login: ::std::result::Result<
            ::std::option::Option<super::MeshStartParamsLogin>,
            ::std::string::String,
        >,
        mode: ::std::result::Result<super::MeshMode, ::std::string::String>,
        renew: ::std::result::Result<::std::option::Option<bool>, ::std::string::String>,
    }
    impl ::std::default::Default for MeshStartParams {
        fn default() -> Self {
            Self {
                auth_key: Ok(Default::default()),
                client_log_upload: Ok(Default::default()),
                login: Ok(Default::default()),
                mode: Err("no value supplied for mode".to_string()),
                renew: Ok(Default::default()),
            }
        }
    }
    impl MeshStartParams {
        pub fn auth_key<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::MeshStartParamsAuthKey>>,
            T::Error: ::std::fmt::Display,
        {
            self.auth_key = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for auth_key: {e}"));
            self
        }
        pub fn client_log_upload<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<bool>>,
            T::Error: ::std::fmt::Display,
        {
            self.client_log_upload = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for client_log_upload: {e}"));
            self
        }
        pub fn login<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::MeshStartParamsLogin>>,
            T::Error: ::std::fmt::Display,
        {
            self.login = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for login: {e}"));
            self
        }
        pub fn mode<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshMode>,
            T::Error: ::std::fmt::Display,
        {
            self.mode = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for mode: {e}"));
            self
        }
        pub fn renew<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<bool>>,
            T::Error: ::std::fmt::Display,
        {
            self.renew = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for renew: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<MeshStartParams> for super::MeshStartParams {
        type Error = super::error::ConversionError;
        fn try_from(
            value: MeshStartParams,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                auth_key: value.auth_key?,
                client_log_upload: value.client_log_upload?,
                login: value.login?,
                mode: value.mode?,
                renew: value.renew?,
            })
        }
    }
    impl ::std::convert::From<super::MeshStartParams> for MeshStartParams {
        fn from(value: super::MeshStartParams) -> Self {
            Self {
                auth_key: Ok(value.auth_key),
                client_log_upload: Ok(value.client_log_upload),
                login: Ok(value.login),
                mode: Ok(value.mode),
                renew: Ok(value.renew),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct MeshStartResult {
        mode: ::std::result::Result<super::MeshMode, ::std::string::String>,
        started: ::std::result::Result<bool, ::std::string::String>,
    }
    impl ::std::default::Default for MeshStartResult {
        fn default() -> Self {
            Self {
                mode: Err("no value supplied for mode".to_string()),
                started: Err("no value supplied for started".to_string()),
            }
        }
    }
    impl MeshStartResult {
        pub fn mode<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::MeshMode>,
            T::Error: ::std::fmt::Display,
        {
            self.mode = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for mode: {e}"));
            self
        }
        pub fn started<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<bool>,
            T::Error: ::std::fmt::Display,
        {
            self.started = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for started: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<MeshStartResult> for super::MeshStartResult {
        type Error = super::error::ConversionError;
        fn try_from(
            value: MeshStartResult,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                mode: value.mode?,
                started: value.started?,
            })
        }
    }
    impl ::std::convert::From<super::MeshStartResult> for MeshStartResult {
        fn from(value: super::MeshStartResult) -> Self {
            Self {
                mode: Ok(value.mode),
                started: Ok(value.started),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct MeshStopResult {
        stopped: ::std::result::Result<bool, ::std::string::String>,
    }
    impl ::std::default::Default for MeshStopResult {
        fn default() -> Self {
            Self {
                stopped: Err("no value supplied for stopped".to_string()),
            }
        }
    }
    impl MeshStopResult {
        pub fn stopped<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<bool>,
            T::Error: ::std::fmt::Display,
        {
            self.stopped = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for stopped: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<MeshStopResult> for super::MeshStopResult {
        type Error = super::error::ConversionError;
        fn try_from(
            value: MeshStopResult,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                stopped: value.stopped?,
            })
        }
    }
    impl ::std::convert::From<super::MeshStopResult> for MeshStopResult {
        fn from(value: super::MeshStopResult) -> Self {
            Self {
                stopped: Ok(value.stopped),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeBootstrap {
        pairing: ::std::result::Result<super::CustodySecret, ::std::string::String>,
        v: ::std::result::Result<::std::num::NonZeroU64, ::std::string::String>,
    }
    impl ::std::default::Default for NativeBootstrap {
        fn default() -> Self {
            Self {
                pairing: Err("no value supplied for pairing".to_string()),
                v: Err("no value supplied for v".to_string()),
            }
        }
    }
    impl NativeBootstrap {
        pub fn pairing<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::CustodySecret>,
            T::Error: ::std::fmt::Display,
        {
            self.pairing = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for pairing: {e}"));
            self
        }
        pub fn v<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::num::NonZeroU64>,
            T::Error: ::std::fmt::Display,
        {
            self.v = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for v: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeBootstrap> for super::NativeBootstrap {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeBootstrap,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                pairing: value.pairing?,
                v: value.v?,
            })
        }
    }
    impl ::std::convert::From<super::NativeBootstrap> for NativeBootstrap {
        fn from(value: super::NativeBootstrap) -> Self {
            Self {
                pairing: Ok(value.pairing),
                v: Ok(value.v),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeDetachResult {
        noted: ::std::result::Result<bool, ::std::string::String>,
    }
    impl ::std::default::Default for NativeDetachResult {
        fn default() -> Self {
            Self {
                noted: Err("no value supplied for noted".to_string()),
            }
        }
    }
    impl NativeDetachResult {
        pub fn noted<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<bool>,
            T::Error: ::std::fmt::Display,
        {
            self.noted = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for noted: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeDetachResult> for super::NativeDetachResult {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeDetachResult,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                noted: value.noted?,
            })
        }
    }
    impl ::std::convert::From<super::NativeDetachResult> for NativeDetachResult {
        fn from(value: super::NativeDetachResult) -> Self {
            Self {
                noted: Ok(value.noted),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeDoorCaller {
        pid: ::std::result::Result<::std::num::NonZeroU64, ::std::string::String>,
        started_at_ms: ::std::result::Result<u64, ::std::string::String>,
    }
    impl ::std::default::Default for NativeDoorCaller {
        fn default() -> Self {
            Self {
                pid: Err("no value supplied for pid".to_string()),
                started_at_ms: Err("no value supplied for started_at_ms".to_string()),
            }
        }
    }
    impl NativeDoorCaller {
        pub fn pid<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::num::NonZeroU64>,
            T::Error: ::std::fmt::Display,
        {
            self.pid = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for pid: {e}"));
            self
        }
        pub fn started_at_ms<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.started_at_ms = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for started_at_ms: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeDoorCaller> for super::NativeDoorCaller {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeDoorCaller,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                pid: value.pid?,
                started_at_ms: value.started_at_ms?,
            })
        }
    }
    impl ::std::convert::From<super::NativeDoorCaller> for NativeDoorCaller {
        fn from(value: super::NativeDoorCaller) -> Self {
            Self {
                pid: Ok(value.pid),
                started_at_ms: Ok(value.started_at_ms),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeDoorCloseParams {
        conn_id: ::std::result::Result<super::NativeDoorCloseParamsConnId, ::std::string::String>,
        reason: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for NativeDoorCloseParams {
        fn default() -> Self {
            Self {
                conn_id: Err("no value supplied for conn_id".to_string()),
                reason: Ok(Default::default()),
            }
        }
    }
    impl NativeDoorCloseParams {
        pub fn conn_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeDoorCloseParamsConnId>,
            T::Error: ::std::fmt::Display,
        {
            self.conn_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for conn_id: {e}"));
            self
        }
        pub fn reason<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.reason = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for reason: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeDoorCloseParams> for super::NativeDoorCloseParams {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeDoorCloseParams,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                conn_id: value.conn_id?,
                reason: value.reason?,
            })
        }
    }
    impl ::std::convert::From<super::NativeDoorCloseParams> for NativeDoorCloseParams {
        fn from(value: super::NativeDoorCloseParams) -> Self {
            Self {
                conn_id: Ok(value.conn_id),
                reason: Ok(value.reason),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeDoorCloseResult {
        closed: ::std::result::Result<bool, ::std::string::String>,
    }
    impl ::std::default::Default for NativeDoorCloseResult {
        fn default() -> Self {
            Self {
                closed: Err("no value supplied for closed".to_string()),
            }
        }
    }
    impl NativeDoorCloseResult {
        pub fn closed<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<bool>,
            T::Error: ::std::fmt::Display,
        {
            self.closed = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for closed: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeDoorCloseResult> for super::NativeDoorCloseResult {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeDoorCloseResult,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                closed: value.closed?,
            })
        }
    }
    impl ::std::convert::From<super::NativeDoorCloseResult> for NativeDoorCloseResult {
        fn from(value: super::NativeDoorCloseResult) -> Self {
            Self {
                closed: Ok(value.closed),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeDoorClosed {
        conn_id: ::std::result::Result<super::NativeDoorClosedConnId, ::std::string::String>,
        reason: ::std::result::Result<::std::string::String, ::std::string::String>,
        state: ::std::result::Result<::std::string::String, ::std::string::String>,
    }
    impl ::std::default::Default for NativeDoorClosed {
        fn default() -> Self {
            Self {
                conn_id: Err("no value supplied for conn_id".to_string()),
                reason: Err("no value supplied for reason".to_string()),
                state: Err("no value supplied for state".to_string()),
            }
        }
    }
    impl NativeDoorClosed {
        pub fn conn_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeDoorClosedConnId>,
            T::Error: ::std::fmt::Display,
        {
            self.conn_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for conn_id: {e}"));
            self
        }
        pub fn reason<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.reason = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for reason: {e}"));
            self
        }
        pub fn state<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.state = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for state: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeDoorClosed> for super::NativeDoorClosed {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeDoorClosed,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                conn_id: value.conn_id?,
                reason: value.reason?,
                state: value.state?,
            })
        }
    }
    impl ::std::convert::From<super::NativeDoorClosed> for NativeDoorClosed {
        fn from(value: super::NativeDoorClosed) -> Self {
            Self {
                conn_id: Ok(value.conn_id),
                reason: Ok(value.reason),
                state: Ok(value.state),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeDoorInfoResult {
        args: ::std::result::Result<::std::vec::Vec<::std::string::String>, ::std::string::String>,
        command: ::std::result::Result<super::NativeDoorInfoResultCommand, ::std::string::String>,
        endpoint: ::std::result::Result<super::NativeDoorInfoResultEndpoint, ::std::string::String>,
    }
    impl ::std::default::Default for NativeDoorInfoResult {
        fn default() -> Self {
            Self {
                args: Err("no value supplied for args".to_string()),
                command: Err("no value supplied for command".to_string()),
                endpoint: Err("no value supplied for endpoint".to_string()),
            }
        }
    }
    impl NativeDoorInfoResult {
        pub fn args<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.args = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for args: {e}"));
            self
        }
        pub fn command<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeDoorInfoResultCommand>,
            T::Error: ::std::fmt::Display,
        {
            self.command = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for command: {e}"));
            self
        }
        pub fn endpoint<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeDoorInfoResultEndpoint>,
            T::Error: ::std::fmt::Display,
        {
            self.endpoint = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for endpoint: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeDoorInfoResult> for super::NativeDoorInfoResult {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeDoorInfoResult,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                args: value.args?,
                command: value.command?,
                endpoint: value.endpoint?,
            })
        }
    }
    impl ::std::convert::From<super::NativeDoorInfoResult> for NativeDoorInfoResult {
        fn from(value: super::NativeDoorInfoResult) -> Self {
            Self {
                args: Ok(value.args),
                command: Ok(value.command),
                endpoint: Ok(value.endpoint),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeDoorOpen {
        caller: ::std::result::Result<super::NativeDoorCaller, ::std::string::String>,
        conn_id: ::std::result::Result<super::NativeDoorOpenConnId, ::std::string::String>,
        lane_id: ::std::result::Result<u64, ::std::string::String>,
        pane: ::std::result::Result<
            ::std::option::Option<super::NativeDoorPane>,
            ::std::string::String,
        >,
        root: ::std::result::Result<
            ::std::option::Option<super::NativeDoorRoot>,
            ::std::string::String,
        >,
        state: ::std::result::Result<::std::string::String, ::std::string::String>,
    }
    impl ::std::default::Default for NativeDoorOpen {
        fn default() -> Self {
            Self {
                caller: Err("no value supplied for caller".to_string()),
                conn_id: Err("no value supplied for conn_id".to_string()),
                lane_id: Err("no value supplied for lane_id".to_string()),
                pane: Ok(Default::default()),
                root: Ok(Default::default()),
                state: Err("no value supplied for state".to_string()),
            }
        }
    }
    impl NativeDoorOpen {
        pub fn caller<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeDoorCaller>,
            T::Error: ::std::fmt::Display,
        {
            self.caller = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for caller: {e}"));
            self
        }
        pub fn conn_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeDoorOpenConnId>,
            T::Error: ::std::fmt::Display,
        {
            self.conn_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for conn_id: {e}"));
            self
        }
        pub fn lane_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.lane_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for lane_id: {e}"));
            self
        }
        pub fn pane<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::NativeDoorPane>>,
            T::Error: ::std::fmt::Display,
        {
            self.pane = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for pane: {e}"));
            self
        }
        pub fn root<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::NativeDoorRoot>>,
            T::Error: ::std::fmt::Display,
        {
            self.root = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for root: {e}"));
            self
        }
        pub fn state<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.state = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for state: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeDoorOpen> for super::NativeDoorOpen {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeDoorOpen,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                caller: value.caller?,
                conn_id: value.conn_id?,
                lane_id: value.lane_id?,
                pane: value.pane?,
                root: value.root?,
                state: value.state?,
            })
        }
    }
    impl ::std::convert::From<super::NativeDoorOpen> for NativeDoorOpen {
        fn from(value: super::NativeDoorOpen) -> Self {
            Self {
                caller: Ok(value.caller),
                conn_id: Ok(value.conn_id),
                lane_id: Ok(value.lane_id),
                pane: Ok(value.pane),
                root: Ok(value.root),
                state: Ok(value.state),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeDoorPane {
        depth: ::std::result::Result<u64, ::std::string::String>,
        terminal_session_id:
            ::std::result::Result<super::NativeDoorPaneTerminalSessionId, ::std::string::String>,
    }
    impl ::std::default::Default for NativeDoorPane {
        fn default() -> Self {
            Self {
                depth: Err("no value supplied for depth".to_string()),
                terminal_session_id: Err("no value supplied for terminal_session_id".to_string()),
            }
        }
    }
    impl NativeDoorPane {
        pub fn depth<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.depth = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for depth: {e}"));
            self
        }
        pub fn terminal_session_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeDoorPaneTerminalSessionId>,
            T::Error: ::std::fmt::Display,
        {
            self.terminal_session_id = value.try_into().map_err(|e| {
                format!("error converting supplied value for terminal_session_id: {e}")
            });
            self
        }
    }
    impl ::std::convert::TryFrom<NativeDoorPane> for super::NativeDoorPane {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeDoorPane,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                depth: value.depth?,
                terminal_session_id: value.terminal_session_id?,
            })
        }
    }
    impl ::std::convert::From<super::NativeDoorPane> for NativeDoorPane {
        fn from(value: super::NativeDoorPane) -> Self {
            Self {
                depth: Ok(value.depth),
                terminal_session_id: Ok(value.terminal_session_id),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeDoorRoot {
        depth: ::std::result::Result<u64, ::std::string::String>,
        root_id: ::std::result::Result<super::NativeDoorRootRootId, ::std::string::String>,
    }
    impl ::std::default::Default for NativeDoorRoot {
        fn default() -> Self {
            Self {
                depth: Err("no value supplied for depth".to_string()),
                root_id: Err("no value supplied for root_id".to_string()),
            }
        }
    }
    impl NativeDoorRoot {
        pub fn depth<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.depth = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for depth: {e}"));
            self
        }
        pub fn root_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeDoorRootRootId>,
            T::Error: ::std::fmt::Display,
        {
            self.root_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for root_id: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeDoorRoot> for super::NativeDoorRoot {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeDoorRoot,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                depth: value.depth?,
                root_id: value.root_id?,
            })
        }
    }
    impl ::std::convert::From<super::NativeDoorRoot> for NativeDoorRoot {
        fn from(value: super::NativeDoorRoot) -> Self {
            Self {
                depth: Ok(value.depth),
                root_id: Ok(value.root_id),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeDoorRootsClearParams {
        root_id:
            ::std::result::Result<super::NativeDoorRootsClearParamsRootId, ::std::string::String>,
    }
    impl ::std::default::Default for NativeDoorRootsClearParams {
        fn default() -> Self {
            Self {
                root_id: Err("no value supplied for root_id".to_string()),
            }
        }
    }
    impl NativeDoorRootsClearParams {
        pub fn root_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeDoorRootsClearParamsRootId>,
            T::Error: ::std::fmt::Display,
        {
            self.root_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for root_id: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeDoorRootsClearParams> for super::NativeDoorRootsClearParams {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeDoorRootsClearParams,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                root_id: value.root_id?,
            })
        }
    }
    impl ::std::convert::From<super::NativeDoorRootsClearParams> for NativeDoorRootsClearParams {
        fn from(value: super::NativeDoorRootsClearParams) -> Self {
            Self {
                root_id: Ok(value.root_id),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeDoorRootsClearResult {
        cleared: ::std::result::Result<bool, ::std::string::String>,
    }
    impl ::std::default::Default for NativeDoorRootsClearResult {
        fn default() -> Self {
            Self {
                cleared: Err("no value supplied for cleared".to_string()),
            }
        }
    }
    impl NativeDoorRootsClearResult {
        pub fn cleared<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<bool>,
            T::Error: ::std::fmt::Display,
        {
            self.cleared = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for cleared: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeDoorRootsClearResult> for super::NativeDoorRootsClearResult {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeDoorRootsClearResult,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                cleared: value.cleared?,
            })
        }
    }
    impl ::std::convert::From<super::NativeDoorRootsClearResult> for NativeDoorRootsClearResult {
        fn from(value: super::NativeDoorRootsClearResult) -> Self {
            Self {
                cleared: Ok(value.cleared),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeDoorRootsSetParams {
        pid: ::std::result::Result<::std::num::NonZeroU64, ::std::string::String>,
        root_id:
            ::std::result::Result<super::NativeDoorRootsSetParamsRootId, ::std::string::String>,
    }
    impl ::std::default::Default for NativeDoorRootsSetParams {
        fn default() -> Self {
            Self {
                pid: Err("no value supplied for pid".to_string()),
                root_id: Err("no value supplied for root_id".to_string()),
            }
        }
    }
    impl NativeDoorRootsSetParams {
        pub fn pid<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::num::NonZeroU64>,
            T::Error: ::std::fmt::Display,
        {
            self.pid = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for pid: {e}"));
            self
        }
        pub fn root_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeDoorRootsSetParamsRootId>,
            T::Error: ::std::fmt::Display,
        {
            self.root_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for root_id: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeDoorRootsSetParams> for super::NativeDoorRootsSetParams {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeDoorRootsSetParams,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                pid: value.pid?,
                root_id: value.root_id?,
            })
        }
    }
    impl ::std::convert::From<super::NativeDoorRootsSetParams> for NativeDoorRootsSetParams {
        fn from(value: super::NativeDoorRootsSetParams) -> Self {
            Self {
                pid: Ok(value.pid),
                root_id: Ok(value.root_id),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeDoorRootsSetResult {
        started_at_ms: ::std::result::Result<u64, ::std::string::String>,
    }
    impl ::std::default::Default for NativeDoorRootsSetResult {
        fn default() -> Self {
            Self {
                started_at_ms: Err("no value supplied for started_at_ms".to_string()),
            }
        }
    }
    impl NativeDoorRootsSetResult {
        pub fn started_at_ms<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.started_at_ms = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for started_at_ms: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeDoorRootsSetResult> for super::NativeDoorRootsSetResult {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeDoorRootsSetResult,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                started_at_ms: value.started_at_ms?,
            })
        }
    }
    impl ::std::convert::From<super::NativeDoorRootsSetResult> for NativeDoorRootsSetResult {
        fn from(value: super::NativeDoorRootsSetResult) -> Self {
            Self {
                started_at_ms: Ok(value.started_at_ms),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeDoorSnapshot {
        doors: ::std::result::Result<::std::vec::Vec<super::NativeDoorOpen>, ::std::string::String>,
    }
    impl ::std::default::Default for NativeDoorSnapshot {
        fn default() -> Self {
            Self {
                doors: Err("no value supplied for doors".to_string()),
            }
        }
    }
    impl NativeDoorSnapshot {
        pub fn doors<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::NativeDoorOpen>>,
            T::Error: ::std::fmt::Display,
        {
            self.doors = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for doors: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeDoorSnapshot> for super::NativeDoorSnapshot {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeDoorSnapshot,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                doors: value.doors?,
            })
        }
    }
    impl ::std::convert::From<super::NativeDoorSnapshot> for NativeDoorSnapshot {
        fn from(value: super::NativeDoorSnapshot) -> Self {
            Self {
                doors: Ok(value.doors),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeDoorSubscribeResult {
        snapshot: ::std::result::Result<super::NativeDoorSnapshot, ::std::string::String>,
        sub_id: ::std::result::Result<::std::string::String, ::std::string::String>,
    }
    impl ::std::default::Default for NativeDoorSubscribeResult {
        fn default() -> Self {
            Self {
                snapshot: Err("no value supplied for snapshot".to_string()),
                sub_id: Err("no value supplied for sub_id".to_string()),
            }
        }
    }
    impl NativeDoorSubscribeResult {
        pub fn snapshot<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeDoorSnapshot>,
            T::Error: ::std::fmt::Display,
        {
            self.snapshot = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for snapshot: {e}"));
            self
        }
        pub fn sub_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.sub_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for sub_id: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeDoorSubscribeResult> for super::NativeDoorSubscribeResult {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeDoorSubscribeResult,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                snapshot: value.snapshot?,
                sub_id: value.sub_id?,
            })
        }
    }
    impl ::std::convert::From<super::NativeDoorSubscribeResult> for NativeDoorSubscribeResult {
        fn from(value: super::NativeDoorSubscribeResult) -> Self {
            Self {
                snapshot: Ok(value.snapshot),
                sub_id: Ok(value.sub_id),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeFileTransferPullParams {
        digest: ::std::result::Result<super::Blake3Hex, ::std::string::String>,
        path: ::std::result::Result<super::FileTransferPath, ::std::string::String>,
        peer: ::std::result::Result<::std::string::String, ::std::string::String>,
        root: ::std::result::Result<super::FileTransferRootName, ::std::string::String>,
        transfer_id: ::std::result::Result<super::FileTransferId, ::std::string::String>,
    }
    impl ::std::default::Default for NativeFileTransferPullParams {
        fn default() -> Self {
            Self {
                digest: Err("no value supplied for digest".to_string()),
                path: Err("no value supplied for path".to_string()),
                peer: Err("no value supplied for peer".to_string()),
                root: Err("no value supplied for root".to_string()),
                transfer_id: Err("no value supplied for transfer_id".to_string()),
            }
        }
    }
    impl NativeFileTransferPullParams {
        pub fn digest<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::Blake3Hex>,
            T::Error: ::std::fmt::Display,
        {
            self.digest = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for digest: {e}"));
            self
        }
        pub fn path<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::FileTransferPath>,
            T::Error: ::std::fmt::Display,
        {
            self.path = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for path: {e}"));
            self
        }
        pub fn peer<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.peer = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for peer: {e}"));
            self
        }
        pub fn root<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::FileTransferRootName>,
            T::Error: ::std::fmt::Display,
        {
            self.root = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for root: {e}"));
            self
        }
        pub fn transfer_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::FileTransferId>,
            T::Error: ::std::fmt::Display,
        {
            self.transfer_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for transfer_id: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeFileTransferPullParams> for super::NativeFileTransferPullParams {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeFileTransferPullParams,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                digest: value.digest?,
                path: value.path?,
                peer: value.peer?,
                root: value.root?,
                transfer_id: value.transfer_id?,
            })
        }
    }
    impl ::std::convert::From<super::NativeFileTransferPullParams> for NativeFileTransferPullParams {
        fn from(value: super::NativeFileTransferPullParams) -> Self {
            Self {
                digest: Ok(value.digest),
                path: Ok(value.path),
                peer: Ok(value.peer),
                root: Ok(value.root),
                transfer_id: Ok(value.transfer_id),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeFileTransferPullResult {
        transfer_id: ::std::result::Result<super::FileTransferId, ::std::string::String>,
    }
    impl ::std::default::Default for NativeFileTransferPullResult {
        fn default() -> Self {
            Self {
                transfer_id: Err("no value supplied for transfer_id".to_string()),
            }
        }
    }
    impl NativeFileTransferPullResult {
        pub fn transfer_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::FileTransferId>,
            T::Error: ::std::fmt::Display,
        {
            self.transfer_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for transfer_id: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeFileTransferPullResult> for super::NativeFileTransferPullResult {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeFileTransferPullResult,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                transfer_id: value.transfer_id?,
            })
        }
    }
    impl ::std::convert::From<super::NativeFileTransferPullResult> for NativeFileTransferPullResult {
        fn from(value: super::NativeFileTransferPullResult) -> Self {
            Self {
                transfer_id: Ok(value.transfer_id),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeFileTransferRoot {
        name: ::std::result::Result<super::FileTransferRootName, ::std::string::String>,
        reason: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        registered: ::std::result::Result<bool, ::std::string::String>,
    }
    impl ::std::default::Default for NativeFileTransferRoot {
        fn default() -> Self {
            Self {
                name: Err("no value supplied for name".to_string()),
                reason: Ok(Default::default()),
                registered: Err("no value supplied for registered".to_string()),
            }
        }
    }
    impl NativeFileTransferRoot {
        pub fn name<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::FileTransferRootName>,
            T::Error: ::std::fmt::Display,
        {
            self.name = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for name: {e}"));
            self
        }
        pub fn reason<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.reason = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for reason: {e}"));
            self
        }
        pub fn registered<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<bool>,
            T::Error: ::std::fmt::Display,
        {
            self.registered = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for registered: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeFileTransferRoot> for super::NativeFileTransferRoot {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeFileTransferRoot,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                name: value.name?,
                reason: value.reason?,
                registered: value.registered?,
            })
        }
    }
    impl ::std::convert::From<super::NativeFileTransferRoot> for NativeFileTransferRoot {
        fn from(value: super::NativeFileTransferRoot) -> Self {
            Self {
                name: Ok(value.name),
                reason: Ok(value.reason),
                registered: Ok(value.registered),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeFileTransferRootsParams {
        roots: ::std::result::Result<
            ::std::vec::Vec<super::FileTransferRootName>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for NativeFileTransferRootsParams {
        fn default() -> Self {
            Self {
                roots: Err("no value supplied for roots".to_string()),
            }
        }
    }
    impl NativeFileTransferRootsParams {
        pub fn roots<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::FileTransferRootName>>,
            T::Error: ::std::fmt::Display,
        {
            self.roots = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for roots: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeFileTransferRootsParams>
        for super::NativeFileTransferRootsParams
    {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeFileTransferRootsParams,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                roots: value.roots?,
            })
        }
    }
    impl ::std::convert::From<super::NativeFileTransferRootsParams> for NativeFileTransferRootsParams {
        fn from(value: super::NativeFileTransferRootsParams) -> Self {
            Self {
                roots: Ok(value.roots),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeFileTransferRootsResult {
        roots: ::std::result::Result<
            ::std::vec::Vec<super::NativeFileTransferRoot>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for NativeFileTransferRootsResult {
        fn default() -> Self {
            Self {
                roots: Err("no value supplied for roots".to_string()),
            }
        }
    }
    impl NativeFileTransferRootsResult {
        pub fn roots<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::NativeFileTransferRoot>>,
            T::Error: ::std::fmt::Display,
        {
            self.roots = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for roots: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeFileTransferRootsResult>
        for super::NativeFileTransferRootsResult
    {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeFileTransferRootsResult,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                roots: value.roots?,
            })
        }
    }
    impl ::std::convert::From<super::NativeFileTransferRootsResult> for NativeFileTransferRootsResult {
        fn from(value: super::NativeFileTransferRootsResult) -> Self {
            Self {
                roots: Ok(value.roots),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeFileTransferRow {
        bytes: ::std::result::Result<u64, ::std::string::String>,
        digest: ::std::result::Result<super::Blake3Hex, ::std::string::String>,
        peer: ::std::result::Result<::std::string::String, ::std::string::String>,
        root: ::std::result::Result<super::FileTransferRootName, ::std::string::String>,
        total: ::std::result::Result<::std::option::Option<u64>, ::std::string::String>,
        transfer_id: ::std::result::Result<super::FileTransferId, ::std::string::String>,
    }
    impl ::std::default::Default for NativeFileTransferRow {
        fn default() -> Self {
            Self {
                bytes: Err("no value supplied for bytes".to_string()),
                digest: Err("no value supplied for digest".to_string()),
                peer: Err("no value supplied for peer".to_string()),
                root: Err("no value supplied for root".to_string()),
                total: Ok(Default::default()),
                transfer_id: Err("no value supplied for transfer_id".to_string()),
            }
        }
    }
    impl NativeFileTransferRow {
        pub fn bytes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.bytes = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for bytes: {e}"));
            self
        }
        pub fn digest<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::Blake3Hex>,
            T::Error: ::std::fmt::Display,
        {
            self.digest = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for digest: {e}"));
            self
        }
        pub fn peer<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.peer = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for peer: {e}"));
            self
        }
        pub fn root<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::FileTransferRootName>,
            T::Error: ::std::fmt::Display,
        {
            self.root = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for root: {e}"));
            self
        }
        pub fn total<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<u64>>,
            T::Error: ::std::fmt::Display,
        {
            self.total = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for total: {e}"));
            self
        }
        pub fn transfer_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::FileTransferId>,
            T::Error: ::std::fmt::Display,
        {
            self.transfer_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for transfer_id: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeFileTransferRow> for super::NativeFileTransferRow {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeFileTransferRow,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                bytes: value.bytes?,
                digest: value.digest?,
                peer: value.peer?,
                root: value.root?,
                total: value.total?,
                transfer_id: value.transfer_id?,
            })
        }
    }
    impl ::std::convert::From<super::NativeFileTransferRow> for NativeFileTransferRow {
        fn from(value: super::NativeFileTransferRow) -> Self {
            Self {
                bytes: Ok(value.bytes),
                digest: Ok(value.digest),
                peer: Ok(value.peer),
                root: Ok(value.root),
                total: Ok(value.total),
                transfer_id: Ok(value.transfer_id),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeFileTransferSnapshot {
        transfers: ::std::result::Result<
            ::std::vec::Vec<super::NativeFileTransferRow>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for NativeFileTransferSnapshot {
        fn default() -> Self {
            Self {
                transfers: Err("no value supplied for transfers".to_string()),
            }
        }
    }
    impl NativeFileTransferSnapshot {
        pub fn transfers<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::NativeFileTransferRow>>,
            T::Error: ::std::fmt::Display,
        {
            self.transfers = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for transfers: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeFileTransferSnapshot> for super::NativeFileTransferSnapshot {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeFileTransferSnapshot,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                transfers: value.transfers?,
            })
        }
    }
    impl ::std::convert::From<super::NativeFileTransferSnapshot> for NativeFileTransferSnapshot {
        fn from(value: super::NativeFileTransferSnapshot) -> Self {
            Self {
                transfers: Ok(value.transfers),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeHealth {
        boot_id: ::std::result::Result<::std::string::String, ::std::string::String>,
        state: ::std::result::Result<super::NativeHealthState, ::std::string::String>,
        units: ::std::result::Result<::std::vec::Vec<super::UnitHealth>, ::std::string::String>,
    }
    impl ::std::default::Default for NativeHealth {
        fn default() -> Self {
            Self {
                boot_id: Err("no value supplied for boot_id".to_string()),
                state: Err("no value supplied for state".to_string()),
                units: Err("no value supplied for units".to_string()),
            }
        }
    }
    impl NativeHealth {
        pub fn boot_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.boot_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for boot_id: {e}"));
            self
        }
        pub fn state<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeHealthState>,
            T::Error: ::std::fmt::Display,
        {
            self.state = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for state: {e}"));
            self
        }
        pub fn units<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::UnitHealth>>,
            T::Error: ::std::fmt::Display,
        {
            self.units = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for units: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeHealth> for super::NativeHealth {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeHealth,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                boot_id: value.boot_id?,
                state: value.state?,
                units: value.units?,
            })
        }
    }
    impl ::std::convert::From<super::NativeHealth> for NativeHealth {
        fn from(value: super::NativeHealth) -> Self {
            Self {
                boot_id: Ok(value.boot_id),
                state: Ok(value.state),
                units: Ok(value.units),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeLastManager {
        at: ::std::result::Result<u64, ::std::string::String>,
        planned: ::std::result::Result<bool, ::std::string::String>,
        sessions: ::std::result::Result<::std::option::Option<u64>, ::std::string::String>,
    }
    impl ::std::default::Default for NativeLastManager {
        fn default() -> Self {
            Self {
                at: Err("no value supplied for at".to_string()),
                planned: Err("no value supplied for planned".to_string()),
                sessions: Err("no value supplied for sessions".to_string()),
            }
        }
    }
    impl NativeLastManager {
        pub fn at<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.at = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for at: {e}"));
            self
        }
        pub fn planned<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<bool>,
            T::Error: ::std::fmt::Display,
        {
            self.planned = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for planned: {e}"));
            self
        }
        pub fn sessions<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<u64>>,
            T::Error: ::std::fmt::Display,
        {
            self.sessions = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for sessions: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeLastManager> for super::NativeLastManager {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeLastManager,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                at: value.at?,
                planned: value.planned?,
                sessions: value.sessions?,
            })
        }
    }
    impl ::std::convert::From<super::NativeLastManager> for NativeLastManager {
        fn from(value: super::NativeLastManager) -> Self {
            Self {
                at: Ok(value.at),
                planned: Ok(value.planned),
                sessions: Ok(value.sessions),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeMarksSetParams {
        name: ::std::result::Result<super::NativeMarksSetParamsName, ::std::string::String>,
        value: ::std::result::Result<u64, ::std::string::String>,
    }
    impl ::std::default::Default for NativeMarksSetParams {
        fn default() -> Self {
            Self {
                name: Err("no value supplied for name".to_string()),
                value: Err("no value supplied for value".to_string()),
            }
        }
    }
    impl NativeMarksSetParams {
        pub fn name<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeMarksSetParamsName>,
            T::Error: ::std::fmt::Display,
        {
            self.name = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for name: {e}"));
            self
        }
        pub fn value<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.value = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for value: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeMarksSetParams> for super::NativeMarksSetParams {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeMarksSetParams,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                name: value.name?,
                value: value.value?,
            })
        }
    }
    impl ::std::convert::From<super::NativeMarksSetParams> for NativeMarksSetParams {
        fn from(value: super::NativeMarksSetParams) -> Self {
            Self {
                name: Ok(value.name),
                value: Ok(value.value),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeMarksSetResult {
        value: ::std::result::Result<u64, ::std::string::String>,
    }
    impl ::std::default::Default for NativeMarksSetResult {
        fn default() -> Self {
            Self {
                value: Err("no value supplied for value".to_string()),
            }
        }
    }
    impl NativeMarksSetResult {
        pub fn value<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.value = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for value: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeMarksSetResult> for super::NativeMarksSetResult {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeMarksSetResult,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                value: value.value?,
            })
        }
    }
    impl ::std::convert::From<super::NativeMarksSetResult> for NativeMarksSetResult {
        fn from(value: super::NativeMarksSetResult) -> Self {
            Self {
                value: Ok(value.value),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeMeshFunnelStatus {
        enable_url: ::std::result::Result<
            ::std::option::Option<super::NativeMeshFunnelStatusEnableUrl>,
            ::std::string::String,
        >,
        ports:
            ::std::result::Result<::std::vec::Vec<::std::num::NonZeroU64>, ::std::string::String>,
        reason: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        state: ::std::result::Result<super::NativeMeshFunnelState, ::std::string::String>,
        text: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for NativeMeshFunnelStatus {
        fn default() -> Self {
            Self {
                enable_url: Ok(Default::default()),
                ports: Err("no value supplied for ports".to_string()),
                reason: Ok(Default::default()),
                state: Err("no value supplied for state".to_string()),
                text: Ok(Default::default()),
            }
        }
    }
    impl NativeMeshFunnelStatus {
        pub fn enable_url<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<
                ::std::option::Option<super::NativeMeshFunnelStatusEnableUrl>,
            >,
            T::Error: ::std::fmt::Display,
        {
            self.enable_url = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for enable_url: {e}"));
            self
        }
        pub fn ports<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<::std::num::NonZeroU64>>,
            T::Error: ::std::fmt::Display,
        {
            self.ports = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for ports: {e}"));
            self
        }
        pub fn reason<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.reason = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for reason: {e}"));
            self
        }
        pub fn state<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeMeshFunnelState>,
            T::Error: ::std::fmt::Display,
        {
            self.state = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for state: {e}"));
            self
        }
        pub fn text<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.text = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for text: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeMeshFunnelStatus> for super::NativeMeshFunnelStatus {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeMeshFunnelStatus,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                enable_url: value.enable_url?,
                ports: value.ports?,
                reason: value.reason?,
                state: value.state?,
                text: value.text?,
            })
        }
    }
    impl ::std::convert::From<super::NativeMeshFunnelStatus> for NativeMeshFunnelStatus {
        fn from(value: super::NativeMeshFunnelStatus) -> Self {
            Self {
                enable_url: Ok(value.enable_url),
                ports: Ok(value.ports),
                reason: Ok(value.reason),
                state: Ok(value.state),
                text: Ok(value.text),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeMeshServeUpdateParams {
        public_routes:
            ::std::result::Result<::std::vec::Vec<super::PublicServeRoute>, ::std::string::String>,
        serve_id:
            ::std::result::Result<super::NativeMeshServeUpdateParamsServeId, ::std::string::String>,
        vault_lease: ::std::result::Result<
            ::std::option::Option<super::NativeMeshServeUpdateParamsVaultLease>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for NativeMeshServeUpdateParams {
        fn default() -> Self {
            Self {
                public_routes: Err("no value supplied for public_routes".to_string()),
                serve_id: Err("no value supplied for serve_id".to_string()),
                vault_lease: Ok(Default::default()),
            }
        }
    }
    impl NativeMeshServeUpdateParams {
        pub fn public_routes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::PublicServeRoute>>,
            T::Error: ::std::fmt::Display,
        {
            self.public_routes = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for public_routes: {e}"));
            self
        }
        pub fn serve_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeMeshServeUpdateParamsServeId>,
            T::Error: ::std::fmt::Display,
        {
            self.serve_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for serve_id: {e}"));
            self
        }
        pub fn vault_lease<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<
                ::std::option::Option<super::NativeMeshServeUpdateParamsVaultLease>,
            >,
            T::Error: ::std::fmt::Display,
        {
            self.vault_lease = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for vault_lease: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeMeshServeUpdateParams> for super::NativeMeshServeUpdateParams {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeMeshServeUpdateParams,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                public_routes: value.public_routes?,
                serve_id: value.serve_id?,
                vault_lease: value.vault_lease?,
            })
        }
    }
    impl ::std::convert::From<super::NativeMeshServeUpdateParams> for NativeMeshServeUpdateParams {
        fn from(value: super::NativeMeshServeUpdateParams) -> Self {
            Self {
                public_routes: Ok(value.public_routes),
                serve_id: Ok(value.serve_id),
                vault_lease: Ok(value.vault_lease),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeMeshServeUpdateResult {
        routes: ::std::result::Result<u64, ::std::string::String>,
        serve_id:
            ::std::result::Result<super::NativeMeshServeUpdateResultServeId, ::std::string::String>,
    }
    impl ::std::default::Default for NativeMeshServeUpdateResult {
        fn default() -> Self {
            Self {
                routes: Err("no value supplied for routes".to_string()),
                serve_id: Err("no value supplied for serve_id".to_string()),
            }
        }
    }
    impl NativeMeshServeUpdateResult {
        pub fn routes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.routes = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for routes: {e}"));
            self
        }
        pub fn serve_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeMeshServeUpdateResultServeId>,
            T::Error: ::std::fmt::Display,
        {
            self.serve_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for serve_id: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeMeshServeUpdateResult> for super::NativeMeshServeUpdateResult {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeMeshServeUpdateResult,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                routes: value.routes?,
                serve_id: value.serve_id?,
            })
        }
    }
    impl ::std::convert::From<super::NativeMeshServeUpdateResult> for NativeMeshServeUpdateResult {
        fn from(value: super::NativeMeshServeUpdateResult) -> Self {
            Self {
                routes: Ok(value.routes),
                serve_id: Ok(value.serve_id),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativePrepareRestartParams {
        reason: ::std::result::Result<super::NativeRestartReason, ::std::string::String>,
        to_version: ::std::result::Result<
            ::std::option::Option<super::NativePrepareRestartParamsToVersion>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for NativePrepareRestartParams {
        fn default() -> Self {
            Self {
                reason: Err("no value supplied for reason".to_string()),
                to_version: Ok(Default::default()),
            }
        }
    }
    impl NativePrepareRestartParams {
        pub fn reason<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeRestartReason>,
            T::Error: ::std::fmt::Display,
        {
            self.reason = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for reason: {e}"));
            self
        }
        pub fn to_version<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<
                ::std::option::Option<super::NativePrepareRestartParamsToVersion>,
            >,
            T::Error: ::std::fmt::Display,
        {
            self.to_version = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for to_version: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativePrepareRestartParams> for super::NativePrepareRestartParams {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativePrepareRestartParams,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                reason: value.reason?,
                to_version: value.to_version?,
            })
        }
    }
    impl ::std::convert::From<super::NativePrepareRestartParams> for NativePrepareRestartParams {
        fn from(value: super::NativePrepareRestartParams) -> Self {
            Self {
                reason: Ok(value.reason),
                to_version: Ok(value.to_version),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativePrepareRestartResult {
        recorded: ::std::result::Result<bool, ::std::string::String>,
    }
    impl ::std::default::Default for NativePrepareRestartResult {
        fn default() -> Self {
            Self {
                recorded: Err("no value supplied for recorded".to_string()),
            }
        }
    }
    impl NativePrepareRestartResult {
        pub fn recorded<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<bool>,
            T::Error: ::std::fmt::Display,
        {
            self.recorded = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for recorded: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativePrepareRestartResult> for super::NativePrepareRestartResult {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativePrepareRestartResult,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                recorded: value.recorded?,
            })
        }
    }
    impl ::std::convert::From<super::NativePrepareRestartResult> for NativePrepareRestartResult {
        fn from(value: super::NativePrepareRestartResult) -> Self {
            Self {
                recorded: Ok(value.recorded),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeShutdownParams {
        reason: ::std::result::Result<super::NativeRestartReason, ::std::string::String>,
    }
    impl ::std::default::Default for NativeShutdownParams {
        fn default() -> Self {
            Self {
                reason: Err("no value supplied for reason".to_string()),
            }
        }
    }
    impl NativeShutdownParams {
        pub fn reason<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeRestartReason>,
            T::Error: ::std::fmt::Display,
        {
            self.reason = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for reason: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeShutdownParams> for super::NativeShutdownParams {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeShutdownParams,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                reason: value.reason?,
            })
        }
    }
    impl ::std::convert::From<super::NativeShutdownParams> for NativeShutdownParams {
        fn from(value: super::NativeShutdownParams) -> Self {
            Self {
                reason: Ok(value.reason),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeShutdownResult {
        stopping: ::std::result::Result<bool, ::std::string::String>,
    }
    impl ::std::default::Default for NativeShutdownResult {
        fn default() -> Self {
            Self {
                stopping: Err("no value supplied for stopping".to_string()),
            }
        }
    }
    impl NativeShutdownResult {
        pub fn stopping<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<bool>,
            T::Error: ::std::fmt::Display,
        {
            self.stopping = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for stopping: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeShutdownResult> for super::NativeShutdownResult {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeShutdownResult,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                stopping: value.stopping?,
            })
        }
    }
    impl ::std::convert::From<super::NativeShutdownResult> for NativeShutdownResult {
        fn from(value: super::NativeShutdownResult) -> Self {
            Self {
                stopping: Ok(value.stopping),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeTerminalStartedForSetParams {
        session_id: ::std::result::Result<super::TerminalStartedForId, ::std::string::String>,
        started_for: ::std::result::Result<
            ::std::option::Option<super::TerminalStartedFor>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for NativeTerminalStartedForSetParams {
        fn default() -> Self {
            Self {
                session_id: Err("no value supplied for session_id".to_string()),
                started_for: Ok(Default::default()),
            }
        }
    }
    impl NativeTerminalStartedForSetParams {
        pub fn session_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::TerminalStartedForId>,
            T::Error: ::std::fmt::Display,
        {
            self.session_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for session_id: {e}"));
            self
        }
        pub fn started_for<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::TerminalStartedFor>>,
            T::Error: ::std::fmt::Display,
        {
            self.started_for = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for started_for: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeTerminalStartedForSetParams>
        for super::NativeTerminalStartedForSetParams
    {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeTerminalStartedForSetParams,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                session_id: value.session_id?,
                started_for: value.started_for?,
            })
        }
    }
    impl ::std::convert::From<super::NativeTerminalStartedForSetParams>
        for NativeTerminalStartedForSetParams
    {
        fn from(value: super::NativeTerminalStartedForSetParams) -> Self {
            Self {
                session_id: Ok(value.session_id),
                started_for: Ok(value.started_for),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeTickParams {
        boot_id: ::std::result::Result<::std::string::String, ::std::string::String>,
        seq: ::std::result::Result<u64, ::std::string::String>,
        ts: ::std::result::Result<i64, ::std::string::String>,
    }
    impl ::std::default::Default for NativeTickParams {
        fn default() -> Self {
            Self {
                boot_id: Err("no value supplied for boot_id".to_string()),
                seq: Err("no value supplied for seq".to_string()),
                ts: Err("no value supplied for ts".to_string()),
            }
        }
    }
    impl NativeTickParams {
        pub fn boot_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.boot_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for boot_id: {e}"));
            self
        }
        pub fn seq<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.seq = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for seq: {e}"));
            self
        }
        pub fn ts<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<i64>,
            T::Error: ::std::fmt::Display,
        {
            self.ts = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for ts: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeTickParams> for super::NativeTickParams {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeTickParams,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                boot_id: value.boot_id?,
                seq: value.seq?,
                ts: value.ts?,
            })
        }
    }
    impl ::std::convert::From<super::NativeTickParams> for NativeTickParams {
        fn from(value: super::NativeTickParams) -> Self {
            Self {
                boot_id: Ok(value.boot_id),
                seq: Ok(value.seq),
                ts: Ok(value.ts),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeVitalsReading {
        child: ::std::result::Result<
            ::std::option::Option<super::NativeVitalsChild>,
            ::std::string::String,
        >,
        cpu_system_us: ::std::result::Result<u64, ::std::string::String>,
        cpu_user_us: ::std::result::Result<u64, ::std::string::String>,
        disk_read_bytes: ::std::result::Result<::std::option::Option<u64>, ::std::string::String>,
        disk_written_bytes:
            ::std::result::Result<::std::option::Option<u64>, ::std::string::String>,
        energy_nj: ::std::result::Result<::std::option::Option<u64>, ::std::string::String>,
        footprint_bytes: ::std::result::Result<::std::option::Option<u64>, ::std::string::String>,
        origin: ::std::result::Result<super::NativeVitalsOrigin, ::std::string::String>,
        pid: ::std::result::Result<::std::num::NonZeroU64, ::std::string::String>,
        resident_bytes: ::std::result::Result<u64, ::std::string::String>,
        started_at: ::std::result::Result<u64, ::std::string::String>,
        tree: ::std::result::Result<
            ::std::option::Option<super::NativeVitalsTree>,
            ::std::string::String,
        >,
        wakeups: ::std::result::Result<::std::option::Option<u64>, ::std::string::String>,
    }
    impl ::std::default::Default for NativeVitalsReading {
        fn default() -> Self {
            Self {
                child: Ok(Default::default()),
                cpu_system_us: Err("no value supplied for cpu_system_us".to_string()),
                cpu_user_us: Err("no value supplied for cpu_user_us".to_string()),
                disk_read_bytes: Err("no value supplied for disk_read_bytes".to_string()),
                disk_written_bytes: Err("no value supplied for disk_written_bytes".to_string()),
                energy_nj: Err("no value supplied for energy_nj".to_string()),
                footprint_bytes: Err("no value supplied for footprint_bytes".to_string()),
                origin: Err("no value supplied for origin".to_string()),
                pid: Err("no value supplied for pid".to_string()),
                resident_bytes: Err("no value supplied for resident_bytes".to_string()),
                started_at: Err("no value supplied for started_at".to_string()),
                tree: Ok(Default::default()),
                wakeups: Err("no value supplied for wakeups".to_string()),
            }
        }
    }
    impl NativeVitalsReading {
        pub fn child<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::NativeVitalsChild>>,
            T::Error: ::std::fmt::Display,
        {
            self.child = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for child: {e}"));
            self
        }
        pub fn cpu_system_us<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.cpu_system_us = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for cpu_system_us: {e}"));
            self
        }
        pub fn cpu_user_us<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.cpu_user_us = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for cpu_user_us: {e}"));
            self
        }
        pub fn disk_read_bytes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<u64>>,
            T::Error: ::std::fmt::Display,
        {
            self.disk_read_bytes = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for disk_read_bytes: {e}"));
            self
        }
        pub fn disk_written_bytes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<u64>>,
            T::Error: ::std::fmt::Display,
        {
            self.disk_written_bytes = value.try_into().map_err(|e| {
                format!("error converting supplied value for disk_written_bytes: {e}")
            });
            self
        }
        pub fn energy_nj<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<u64>>,
            T::Error: ::std::fmt::Display,
        {
            self.energy_nj = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for energy_nj: {e}"));
            self
        }
        pub fn footprint_bytes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<u64>>,
            T::Error: ::std::fmt::Display,
        {
            self.footprint_bytes = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for footprint_bytes: {e}"));
            self
        }
        pub fn origin<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeVitalsOrigin>,
            T::Error: ::std::fmt::Display,
        {
            self.origin = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for origin: {e}"));
            self
        }
        pub fn pid<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::num::NonZeroU64>,
            T::Error: ::std::fmt::Display,
        {
            self.pid = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for pid: {e}"));
            self
        }
        pub fn resident_bytes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.resident_bytes = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for resident_bytes: {e}"));
            self
        }
        pub fn started_at<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.started_at = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for started_at: {e}"));
            self
        }
        pub fn tree<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::NativeVitalsTree>>,
            T::Error: ::std::fmt::Display,
        {
            self.tree = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for tree: {e}"));
            self
        }
        pub fn wakeups<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<u64>>,
            T::Error: ::std::fmt::Display,
        {
            self.wakeups = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for wakeups: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeVitalsReading> for super::NativeVitalsReading {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeVitalsReading,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                child: value.child?,
                cpu_system_us: value.cpu_system_us?,
                cpu_user_us: value.cpu_user_us?,
                disk_read_bytes: value.disk_read_bytes?,
                disk_written_bytes: value.disk_written_bytes?,
                energy_nj: value.energy_nj?,
                footprint_bytes: value.footprint_bytes?,
                origin: value.origin?,
                pid: value.pid?,
                resident_bytes: value.resident_bytes?,
                started_at: value.started_at?,
                tree: value.tree?,
                wakeups: value.wakeups?,
            })
        }
    }
    impl ::std::convert::From<super::NativeVitalsReading> for NativeVitalsReading {
        fn from(value: super::NativeVitalsReading) -> Self {
            Self {
                child: Ok(value.child),
                cpu_system_us: Ok(value.cpu_system_us),
                cpu_user_us: Ok(value.cpu_user_us),
                disk_read_bytes: Ok(value.disk_read_bytes),
                disk_written_bytes: Ok(value.disk_written_bytes),
                energy_nj: Ok(value.energy_nj),
                footprint_bytes: Ok(value.footprint_bytes),
                origin: Ok(value.origin),
                pid: Ok(value.pid),
                resident_bytes: Ok(value.resident_bytes),
                started_at: Ok(value.started_at),
                tree: Ok(value.tree),
                wakeups: Ok(value.wakeups),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeVitalsSample {
        rows: ::std::result::Result<
            ::std::vec::Vec<super::NativeVitalsReading>,
            ::std::string::String,
        >,
        seq: ::std::result::Result<::std::num::NonZeroU64, ::std::string::String>,
        time: ::std::result::Result<u64, ::std::string::String>,
        took_us: ::std::result::Result<u64, ::std::string::String>,
    }
    impl ::std::default::Default for NativeVitalsSample {
        fn default() -> Self {
            Self {
                rows: Err("no value supplied for rows".to_string()),
                seq: Err("no value supplied for seq".to_string()),
                time: Err("no value supplied for time".to_string()),
                took_us: Err("no value supplied for took_us".to_string()),
            }
        }
    }
    impl NativeVitalsSample {
        pub fn rows<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::NativeVitalsReading>>,
            T::Error: ::std::fmt::Display,
        {
            self.rows = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for rows: {e}"));
            self
        }
        pub fn seq<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::num::NonZeroU64>,
            T::Error: ::std::fmt::Display,
        {
            self.seq = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for seq: {e}"));
            self
        }
        pub fn time<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.time = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for time: {e}"));
            self
        }
        pub fn took_us<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.took_us = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for took_us: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeVitalsSample> for super::NativeVitalsSample {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeVitalsSample,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                rows: value.rows?,
                seq: value.seq?,
                time: value.time?,
                took_us: value.took_us?,
            })
        }
    }
    impl ::std::convert::From<super::NativeVitalsSample> for NativeVitalsSample {
        fn from(value: super::NativeVitalsSample) -> Self {
            Self {
                rows: Ok(value.rows),
                seq: Ok(value.seq),
                time: Ok(value.time),
                took_us: Ok(value.took_us),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeVitalsSnapshot {
        boot_id: ::std::result::Result<::std::string::String, ::std::string::String>,
        detail: ::std::result::Result<
            ::std::option::Option<super::NativeVitalsSnapshotDetail>,
            ::std::string::String,
        >,
        interval_ms: ::std::result::Result<::std::num::NonZeroU64, ::std::string::String>,
        oldest_seq: ::std::result::Result<u64, ::std::string::String>,
        samples: ::std::result::Result<
            ::std::vec::Vec<super::NativeVitalsSample>,
            ::std::string::String,
        >,
        state: ::std::result::Result<super::NativeVitalsState, ::std::string::String>,
        v: ::std::result::Result<::std::num::NonZeroU64, ::std::string::String>,
    }
    impl ::std::default::Default for NativeVitalsSnapshot {
        fn default() -> Self {
            Self {
                boot_id: Err("no value supplied for boot_id".to_string()),
                detail: Ok(Default::default()),
                interval_ms: Err("no value supplied for interval_ms".to_string()),
                oldest_seq: Err("no value supplied for oldest_seq".to_string()),
                samples: Err("no value supplied for samples".to_string()),
                state: Err("no value supplied for state".to_string()),
                v: Err("no value supplied for v".to_string()),
            }
        }
    }
    impl NativeVitalsSnapshot {
        pub fn boot_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.boot_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for boot_id: {e}"));
            self
        }
        pub fn detail<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::NativeVitalsSnapshotDetail>>,
            T::Error: ::std::fmt::Display,
        {
            self.detail = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for detail: {e}"));
            self
        }
        pub fn interval_ms<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::num::NonZeroU64>,
            T::Error: ::std::fmt::Display,
        {
            self.interval_ms = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for interval_ms: {e}"));
            self
        }
        pub fn oldest_seq<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.oldest_seq = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for oldest_seq: {e}"));
            self
        }
        pub fn samples<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::NativeVitalsSample>>,
            T::Error: ::std::fmt::Display,
        {
            self.samples = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for samples: {e}"));
            self
        }
        pub fn state<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeVitalsState>,
            T::Error: ::std::fmt::Display,
        {
            self.state = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for state: {e}"));
            self
        }
        pub fn v<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::num::NonZeroU64>,
            T::Error: ::std::fmt::Display,
        {
            self.v = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for v: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeVitalsSnapshot> for super::NativeVitalsSnapshot {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeVitalsSnapshot,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                boot_id: value.boot_id?,
                detail: value.detail?,
                interval_ms: value.interval_ms?,
                oldest_seq: value.oldest_seq?,
                samples: value.samples?,
                state: value.state?,
                v: value.v?,
            })
        }
    }
    impl ::std::convert::From<super::NativeVitalsSnapshot> for NativeVitalsSnapshot {
        fn from(value: super::NativeVitalsSnapshot) -> Self {
            Self {
                boot_id: Ok(value.boot_id),
                detail: Ok(value.detail),
                interval_ms: Ok(value.interval_ms),
                oldest_seq: Ok(value.oldest_seq),
                samples: Ok(value.samples),
                state: Ok(value.state),
                v: Ok(value.v),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeVitalsSubscribeParams {
        since_seq: ::std::result::Result<::std::option::Option<u64>, ::std::string::String>,
    }
    impl ::std::default::Default for NativeVitalsSubscribeParams {
        fn default() -> Self {
            Self {
                since_seq: Ok(Default::default()),
            }
        }
    }
    impl NativeVitalsSubscribeParams {
        pub fn since_seq<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<u64>>,
            T::Error: ::std::fmt::Display,
        {
            self.since_seq = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for since_seq: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeVitalsSubscribeParams> for super::NativeVitalsSubscribeParams {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeVitalsSubscribeParams,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                since_seq: value.since_seq?,
            })
        }
    }
    impl ::std::convert::From<super::NativeVitalsSubscribeParams> for NativeVitalsSubscribeParams {
        fn from(value: super::NativeVitalsSubscribeParams) -> Self {
            Self {
                since_seq: Ok(value.since_seq),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeVitalsSubscribeResult {
        snapshot: ::std::result::Result<super::NativeVitalsSnapshot, ::std::string::String>,
        sub_id: ::std::result::Result<::std::string::String, ::std::string::String>,
    }
    impl ::std::default::Default for NativeVitalsSubscribeResult {
        fn default() -> Self {
            Self {
                snapshot: Err("no value supplied for snapshot".to_string()),
                sub_id: Err("no value supplied for sub_id".to_string()),
            }
        }
    }
    impl NativeVitalsSubscribeResult {
        pub fn snapshot<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::NativeVitalsSnapshot>,
            T::Error: ::std::fmt::Display,
        {
            self.snapshot = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for snapshot: {e}"));
            self
        }
        pub fn sub_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.sub_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for sub_id: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeVitalsSubscribeResult> for super::NativeVitalsSubscribeResult {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeVitalsSubscribeResult,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                snapshot: value.snapshot?,
                sub_id: value.sub_id?,
            })
        }
    }
    impl ::std::convert::From<super::NativeVitalsSubscribeResult> for NativeVitalsSubscribeResult {
        fn from(value: super::NativeVitalsSubscribeResult) -> Self {
            Self {
                snapshot: Ok(value.snapshot),
                sub_id: Ok(value.sub_id),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeVitalsTree {
        cpu_us: ::std::result::Result<u64, ::std::string::String>,
        footprint_bytes: ::std::result::Result<u64, ::std::string::String>,
        processes: ::std::result::Result<u64, ::std::string::String>,
    }
    impl ::std::default::Default for NativeVitalsTree {
        fn default() -> Self {
            Self {
                cpu_us: Err("no value supplied for cpu_us".to_string()),
                footprint_bytes: Err("no value supplied for footprint_bytes".to_string()),
                processes: Err("no value supplied for processes".to_string()),
            }
        }
    }
    impl NativeVitalsTree {
        pub fn cpu_us<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.cpu_us = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for cpu_us: {e}"));
            self
        }
        pub fn footprint_bytes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.footprint_bytes = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for footprint_bytes: {e}"));
            self
        }
        pub fn processes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.processes = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for processes: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeVitalsTree> for super::NativeVitalsTree {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeVitalsTree,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                cpu_us: value.cpu_us?,
                footprint_bytes: value.footprint_bytes?,
                processes: value.processes?,
            })
        }
    }
    impl ::std::convert::From<super::NativeVitalsTree> for NativeVitalsTree {
        fn from(value: super::NativeVitalsTree) -> Self {
            Self {
                cpu_us: Ok(value.cpu_us),
                footprint_bytes: Ok(value.footprint_bytes),
                processes: Ok(value.processes),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeVitalsWatchEntry {
        pid: ::std::result::Result<::std::num::NonZeroU64, ::std::string::String>,
        tree: ::std::result::Result<bool, ::std::string::String>,
    }
    impl ::std::default::Default for NativeVitalsWatchEntry {
        fn default() -> Self {
            Self {
                pid: Err("no value supplied for pid".to_string()),
                tree: Err("no value supplied for tree".to_string()),
            }
        }
    }
    impl NativeVitalsWatchEntry {
        pub fn pid<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::num::NonZeroU64>,
            T::Error: ::std::fmt::Display,
        {
            self.pid = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for pid: {e}"));
            self
        }
        pub fn tree<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<bool>,
            T::Error: ::std::fmt::Display,
        {
            self.tree = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for tree: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeVitalsWatchEntry> for super::NativeVitalsWatchEntry {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeVitalsWatchEntry,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                pid: value.pid?,
                tree: value.tree?,
            })
        }
    }
    impl ::std::convert::From<super::NativeVitalsWatchEntry> for NativeVitalsWatchEntry {
        fn from(value: super::NativeVitalsWatchEntry) -> Self {
            Self {
                pid: Ok(value.pid),
                tree: Ok(value.tree),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeVitalsWatchSetParams {
        recording: ::std::result::Result<::std::option::Option<bool>, ::std::string::String>,
        watch: ::std::result::Result<
            ::std::vec::Vec<super::NativeVitalsWatchEntry>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for NativeVitalsWatchSetParams {
        fn default() -> Self {
            Self {
                recording: Ok(Default::default()),
                watch: Err("no value supplied for watch".to_string()),
            }
        }
    }
    impl NativeVitalsWatchSetParams {
        pub fn recording<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<bool>>,
            T::Error: ::std::fmt::Display,
        {
            self.recording = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for recording: {e}"));
            self
        }
        pub fn watch<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::NativeVitalsWatchEntry>>,
            T::Error: ::std::fmt::Display,
        {
            self.watch = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for watch: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeVitalsWatchSetParams> for super::NativeVitalsWatchSetParams {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeVitalsWatchSetParams,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                recording: value.recording?,
                watch: value.watch?,
            })
        }
    }
    impl ::std::convert::From<super::NativeVitalsWatchSetParams> for NativeVitalsWatchSetParams {
        fn from(value: super::NativeVitalsWatchSetParams) -> Self {
            Self {
                recording: Ok(value.recording),
                watch: Ok(value.watch),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct NativeVitalsWatchSetResult {
        recording: ::std::result::Result<::std::option::Option<bool>, ::std::string::String>,
        watching: ::std::result::Result<u64, ::std::string::String>,
    }
    impl ::std::default::Default for NativeVitalsWatchSetResult {
        fn default() -> Self {
            Self {
                recording: Ok(Default::default()),
                watching: Err("no value supplied for watching".to_string()),
            }
        }
    }
    impl NativeVitalsWatchSetResult {
        pub fn recording<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<bool>>,
            T::Error: ::std::fmt::Display,
        {
            self.recording = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for recording: {e}"));
            self
        }
        pub fn watching<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.watching = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for watching: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<NativeVitalsWatchSetResult> for super::NativeVitalsWatchSetResult {
        type Error = super::error::ConversionError;
        fn try_from(
            value: NativeVitalsWatchSetResult,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                recording: value.recording?,
                watching: value.watching?,
            })
        }
    }
    impl ::std::convert::From<super::NativeVitalsWatchSetResult> for NativeVitalsWatchSetResult {
        fn from(value: super::NativeVitalsWatchSetResult) -> Self {
            Self {
                recording: Ok(value.recording),
                watching: Ok(value.watching),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct ObservedStaleCell {
        cell_boot_id:
            ::std::result::Result<super::ObservedStaleCellCellBootId, ::std::string::String>,
        cell_instance_id: ::std::result::Result<i64, ::std::string::String>,
        since: ::std::result::Result<u64, ::std::string::String>,
    }
    impl ::std::default::Default for ObservedStaleCell {
        fn default() -> Self {
            Self {
                cell_boot_id: Err("no value supplied for cell_boot_id".to_string()),
                cell_instance_id: Err("no value supplied for cell_instance_id".to_string()),
                since: Err("no value supplied for since".to_string()),
            }
        }
    }
    impl ObservedStaleCell {
        pub fn cell_boot_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::ObservedStaleCellCellBootId>,
            T::Error: ::std::fmt::Display,
        {
            self.cell_boot_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for cell_boot_id: {e}"));
            self
        }
        pub fn cell_instance_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<i64>,
            T::Error: ::std::fmt::Display,
        {
            self.cell_instance_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for cell_instance_id: {e}"));
            self
        }
        pub fn since<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.since = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for since: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<ObservedStaleCell> for super::ObservedStaleCell {
        type Error = super::error::ConversionError;
        fn try_from(
            value: ObservedStaleCell,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                cell_boot_id: value.cell_boot_id?,
                cell_instance_id: value.cell_instance_id?,
                since: value.since?,
            })
        }
    }
    impl ::std::convert::From<super::ObservedStaleCell> for ObservedStaleCell {
        fn from(value: super::ObservedStaleCell) -> Self {
            Self {
                cell_boot_id: Ok(value.cell_boot_id),
                cell_instance_id: Ok(value.cell_instance_id),
                since: Ok(value.since),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct ObservedState {
        boot_id: ::std::result::Result<::std::string::String, ::std::string::String>,
        generation: ::std::result::Result<i64, ::std::string::String>,
        inventory_bound_ms:
            ::std::result::Result<::std::option::Option<u64>, ::std::string::String>,
        stale_cells:
            ::std::result::Result<::std::vec::Vec<super::ObservedStaleCell>, ::std::string::String>,
        terminals:
            ::std::result::Result<::std::vec::Vec<super::ObservedTerminal>, ::std::string::String>,
        workers:
            ::std::result::Result<::std::vec::Vec<super::ObservedWorker>, ::std::string::String>,
    }
    impl ::std::default::Default for ObservedState {
        fn default() -> Self {
            Self {
                boot_id: Err("no value supplied for boot_id".to_string()),
                generation: Err("no value supplied for generation".to_string()),
                inventory_bound_ms: Ok(Default::default()),
                stale_cells: Ok(Default::default()),
                terminals: Err("no value supplied for terminals".to_string()),
                workers: Err("no value supplied for workers".to_string()),
            }
        }
    }
    impl ObservedState {
        pub fn boot_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.boot_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for boot_id: {e}"));
            self
        }
        pub fn generation<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<i64>,
            T::Error: ::std::fmt::Display,
        {
            self.generation = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for generation: {e}"));
            self
        }
        pub fn inventory_bound_ms<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<u64>>,
            T::Error: ::std::fmt::Display,
        {
            self.inventory_bound_ms = value.try_into().map_err(|e| {
                format!("error converting supplied value for inventory_bound_ms: {e}")
            });
            self
        }
        pub fn stale_cells<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::ObservedStaleCell>>,
            T::Error: ::std::fmt::Display,
        {
            self.stale_cells = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for stale_cells: {e}"));
            self
        }
        pub fn terminals<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::ObservedTerminal>>,
            T::Error: ::std::fmt::Display,
        {
            self.terminals = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for terminals: {e}"));
            self
        }
        pub fn workers<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::ObservedWorker>>,
            T::Error: ::std::fmt::Display,
        {
            self.workers = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for workers: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<ObservedState> for super::ObservedState {
        type Error = super::error::ConversionError;
        fn try_from(
            value: ObservedState,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                boot_id: value.boot_id?,
                generation: value.generation?,
                inventory_bound_ms: value.inventory_bound_ms?,
                stale_cells: value.stale_cells?,
                terminals: value.terminals?,
                workers: value.workers?,
            })
        }
    }
    impl ::std::convert::From<super::ObservedState> for ObservedState {
        fn from(value: super::ObservedState) -> Self {
            Self {
                boot_id: Ok(value.boot_id),
                generation: Ok(value.generation),
                inventory_bound_ms: Ok(value.inventory_bound_ms),
                stale_cells: Ok(value.stale_cells),
                terminals: Ok(value.terminals),
                workers: Ok(value.workers),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct ObservedTerminal {
        activity: ::std::result::Result<
            ::std::option::Option<super::ObservedTerminalActivity>,
            ::std::string::String,
        >,
        cell: ::std::result::Result<
            ::std::option::Option<super::ObservedTerminalCell>,
            ::std::string::String,
        >,
        created_at: ::std::result::Result<::std::option::Option<i64>, ::std::string::String>,
        creation_id: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        cwd: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        exited: ::std::result::Result<::std::option::Option<bool>, ::std::string::String>,
        input_used: ::std::result::Result<::std::option::Option<bool>, ::std::string::String>,
        persistence: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        pid: ::std::result::Result<::std::option::Option<i64>, ::std::string::String>,
        session_id: ::std::result::Result<::std::string::String, ::std::string::String>,
        title: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for ObservedTerminal {
        fn default() -> Self {
            Self {
                activity: Ok(Default::default()),
                cell: Ok(Default::default()),
                created_at: Ok(Default::default()),
                creation_id: Ok(Default::default()),
                cwd: Ok(Default::default()),
                exited: Ok(Default::default()),
                input_used: Ok(Default::default()),
                persistence: Ok(Default::default()),
                pid: Ok(Default::default()),
                session_id: Err("no value supplied for session_id".to_string()),
                title: Ok(Default::default()),
            }
        }
    }
    impl ObservedTerminal {
        pub fn activity<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::ObservedTerminalActivity>>,
            T::Error: ::std::fmt::Display,
        {
            self.activity = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for activity: {e}"));
            self
        }
        pub fn cell<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::ObservedTerminalCell>>,
            T::Error: ::std::fmt::Display,
        {
            self.cell = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for cell: {e}"));
            self
        }
        pub fn created_at<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<i64>>,
            T::Error: ::std::fmt::Display,
        {
            self.created_at = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for created_at: {e}"));
            self
        }
        pub fn creation_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.creation_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for creation_id: {e}"));
            self
        }
        pub fn cwd<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.cwd = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for cwd: {e}"));
            self
        }
        pub fn exited<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<bool>>,
            T::Error: ::std::fmt::Display,
        {
            self.exited = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for exited: {e}"));
            self
        }
        pub fn input_used<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<bool>>,
            T::Error: ::std::fmt::Display,
        {
            self.input_used = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for input_used: {e}"));
            self
        }
        pub fn persistence<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.persistence = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for persistence: {e}"));
            self
        }
        pub fn pid<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<i64>>,
            T::Error: ::std::fmt::Display,
        {
            self.pid = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for pid: {e}"));
            self
        }
        pub fn session_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.session_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for session_id: {e}"));
            self
        }
        pub fn title<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.title = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for title: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<ObservedTerminal> for super::ObservedTerminal {
        type Error = super::error::ConversionError;
        fn try_from(
            value: ObservedTerminal,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                activity: value.activity?,
                cell: value.cell?,
                created_at: value.created_at?,
                creation_id: value.creation_id?,
                cwd: value.cwd?,
                exited: value.exited?,
                input_used: value.input_used?,
                persistence: value.persistence?,
                pid: value.pid?,
                session_id: value.session_id?,
                title: value.title?,
            })
        }
    }
    impl ::std::convert::From<super::ObservedTerminal> for ObservedTerminal {
        fn from(value: super::ObservedTerminal) -> Self {
            Self {
                activity: Ok(value.activity),
                cell: Ok(value.cell),
                created_at: Ok(value.created_at),
                creation_id: Ok(value.creation_id),
                cwd: Ok(value.cwd),
                exited: Ok(value.exited),
                input_used: Ok(value.input_used),
                persistence: Ok(value.persistence),
                pid: Ok(value.pid),
                session_id: Ok(value.session_id),
                title: Ok(value.title),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct ObservedTerminalActivity {
        kind: ::std::result::Result<::std::string::String, ::std::string::String>,
    }
    impl ::std::default::Default for ObservedTerminalActivity {
        fn default() -> Self {
            Self {
                kind: Err("no value supplied for kind".to_string()),
            }
        }
    }
    impl ObservedTerminalActivity {
        pub fn kind<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.kind = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for kind: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<ObservedTerminalActivity> for super::ObservedTerminalActivity {
        type Error = super::error::ConversionError;
        fn try_from(
            value: ObservedTerminalActivity,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self { kind: value.kind? })
        }
    }
    impl ::std::convert::From<super::ObservedTerminalActivity> for ObservedTerminalActivity {
        fn from(value: super::ObservedTerminalActivity) -> Self {
            Self {
                kind: Ok(value.kind),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct ObservedTerminalCell {
        cell_boot_id: ::std::result::Result<::std::string::String, ::std::string::String>,
        cell_instance_id: ::std::result::Result<i64, ::std::string::String>,
        role: ::std::result::Result<
            ::std::option::Option<super::TerminalCellRole>,
            ::std::string::String,
        >,
        workload_class: ::std::result::Result<
            ::std::option::Option<super::TerminalWorkloadClass>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for ObservedTerminalCell {
        fn default() -> Self {
            Self {
                cell_boot_id: Err("no value supplied for cell_boot_id".to_string()),
                cell_instance_id: Err("no value supplied for cell_instance_id".to_string()),
                role: Ok(Default::default()),
                workload_class: Ok(Default::default()),
            }
        }
    }
    impl ObservedTerminalCell {
        pub fn cell_boot_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.cell_boot_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for cell_boot_id: {e}"));
            self
        }
        pub fn cell_instance_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<i64>,
            T::Error: ::std::fmt::Display,
        {
            self.cell_instance_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for cell_instance_id: {e}"));
            self
        }
        pub fn role<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::TerminalCellRole>>,
            T::Error: ::std::fmt::Display,
        {
            self.role = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for role: {e}"));
            self
        }
        pub fn workload_class<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::TerminalWorkloadClass>>,
            T::Error: ::std::fmt::Display,
        {
            self.workload_class = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for workload_class: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<ObservedTerminalCell> for super::ObservedTerminalCell {
        type Error = super::error::ConversionError;
        fn try_from(
            value: ObservedTerminalCell,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                cell_boot_id: value.cell_boot_id?,
                cell_instance_id: value.cell_instance_id?,
                role: value.role?,
                workload_class: value.workload_class?,
            })
        }
    }
    impl ::std::convert::From<super::ObservedTerminalCell> for ObservedTerminalCell {
        fn from(value: super::ObservedTerminalCell) -> Self {
            Self {
                cell_boot_id: Ok(value.cell_boot_id),
                cell_instance_id: Ok(value.cell_instance_id),
                role: Ok(value.role),
                workload_class: Ok(value.workload_class),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct ObservedWorker {
        id: ::std::result::Result<::std::string::String, ::std::string::String>,
        state: ::std::result::Result<super::UnitState, ::std::string::String>,
    }
    impl ::std::default::Default for ObservedWorker {
        fn default() -> Self {
            Self {
                id: Err("no value supplied for id".to_string()),
                state: Err("no value supplied for state".to_string()),
            }
        }
    }
    impl ObservedWorker {
        pub fn id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for id: {e}"));
            self
        }
        pub fn state<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::UnitState>,
            T::Error: ::std::fmt::Display,
        {
            self.state = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for state: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<ObservedWorker> for super::ObservedWorker {
        type Error = super::error::ConversionError;
        fn try_from(
            value: ObservedWorker,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                id: value.id?,
                state: value.state?,
            })
        }
    }
    impl ::std::convert::From<super::ObservedWorker> for ObservedWorker {
        fn from(value: super::ObservedWorker) -> Self {
            Self {
                id: Ok(value.id),
                state: Ok(value.state),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct PairingMac {
        boot_id: ::std::result::Result<::std::string::String, ::std::string::String>,
        mac: ::std::result::Result<::std::string::String, ::std::string::String>,
        nonce: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        ts: ::std::result::Result<i64, ::std::string::String>,
    }
    impl ::std::default::Default for PairingMac {
        fn default() -> Self {
            Self {
                boot_id: Err("no value supplied for boot_id".to_string()),
                mac: Err("no value supplied for mac".to_string()),
                nonce: Ok(Default::default()),
                ts: Err("no value supplied for ts".to_string()),
            }
        }
    }
    impl PairingMac {
        pub fn boot_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.boot_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for boot_id: {e}"));
            self
        }
        pub fn mac<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.mac = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for mac: {e}"));
            self
        }
        pub fn nonce<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.nonce = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for nonce: {e}"));
            self
        }
        pub fn ts<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<i64>,
            T::Error: ::std::fmt::Display,
        {
            self.ts = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for ts: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<PairingMac> for super::PairingMac {
        type Error = super::error::ConversionError;
        fn try_from(
            value: PairingMac,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                boot_id: value.boot_id?,
                mac: value.mac?,
                nonce: value.nonce?,
                ts: value.ts?,
            })
        }
    }
    impl ::std::convert::From<super::PairingMac> for PairingMac {
        fn from(value: super::PairingMac) -> Self {
            Self {
                boot_id: Ok(value.boot_id),
                mac: Ok(value.mac),
                nonce: Ok(value.nonce),
                ts: Ok(value.ts),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct PeerInfo {
        addresses:
            ::std::result::Result<::std::vec::Vec<::std::string::String>, ::std::string::String>,
        device_id: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        id: ::std::result::Result<::std::string::String, ::std::string::String>,
        name: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        online: ::std::result::Result<bool, ::std::string::String>,
        whois: ::std::result::Result<
            ::std::option::Option<super::WhoIsIdentity>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for PeerInfo {
        fn default() -> Self {
            Self {
                addresses: Ok(Default::default()),
                device_id: Ok(Default::default()),
                id: Err("no value supplied for id".to_string()),
                name: Ok(Default::default()),
                online: Err("no value supplied for online".to_string()),
                whois: Ok(Default::default()),
            }
        }
    }
    impl PeerInfo {
        pub fn addresses<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.addresses = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for addresses: {e}"));
            self
        }
        pub fn device_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.device_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for device_id: {e}"));
            self
        }
        pub fn id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for id: {e}"));
            self
        }
        pub fn name<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.name = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for name: {e}"));
            self
        }
        pub fn online<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<bool>,
            T::Error: ::std::fmt::Display,
        {
            self.online = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for online: {e}"));
            self
        }
        pub fn whois<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::WhoIsIdentity>>,
            T::Error: ::std::fmt::Display,
        {
            self.whois = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for whois: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<PeerInfo> for super::PeerInfo {
        type Error = super::error::ConversionError;
        fn try_from(value: PeerInfo) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                addresses: value.addresses?,
                device_id: value.device_id?,
                id: value.id?,
                name: value.name?,
                online: value.online?,
                whois: value.whois?,
            })
        }
    }
    impl ::std::convert::From<super::PeerInfo> for PeerInfo {
        fn from(value: super::PeerInfo) -> Self {
            Self {
                addresses: Ok(value.addresses),
                device_id: Ok(value.device_id),
                id: Ok(value.id),
                name: Ok(value.name),
                online: Ok(value.online),
                whois: Ok(value.whois),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct PingAck {
        boot_id: ::std::result::Result<::std::string::String, ::std::string::String>,
        ts: ::std::result::Result<i64, ::std::string::String>,
    }
    impl ::std::default::Default for PingAck {
        fn default() -> Self {
            Self {
                boot_id: Err("no value supplied for boot_id".to_string()),
                ts: Err("no value supplied for ts".to_string()),
            }
        }
    }
    impl PingAck {
        pub fn boot_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.boot_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for boot_id: {e}"));
            self
        }
        pub fn ts<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<i64>,
            T::Error: ::std::fmt::Display,
        {
            self.ts = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for ts: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<PingAck> for super::PingAck {
        type Error = super::error::ConversionError;
        fn try_from(value: PingAck) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                boot_id: value.boot_id?,
                ts: value.ts?,
            })
        }
    }
    impl ::std::convert::From<super::PingAck> for PingAck {
        fn from(value: super::PingAck) -> Self {
            Self {
                boot_id: Ok(value.boot_id),
                ts: Ok(value.ts),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct PluginLogProvenanceV1 {
        entry: ::std::result::Result<super::PluginLogProvenanceV1Entry, ::std::string::String>,
        id: ::std::result::Result<super::LogBoundedIdentityV1, ::std::string::String>,
        install_revision: ::std::result::Result<
            super::PluginLogProvenanceV1InstallRevision,
            ::std::string::String,
        >,
        install_source:
            ::std::result::Result<super::PluginLogProvenanceV1InstallSource, ::std::string::String>,
        trust: ::std::result::Result<super::PluginLogProvenanceV1Trust, ::std::string::String>,
        version: ::std::result::Result<super::PluginLogProvenanceV1Version, ::std::string::String>,
        window_id: ::std::result::Result<
            ::std::option::Option<super::LogBoundedIdentityV1>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for PluginLogProvenanceV1 {
        fn default() -> Self {
            Self {
                entry: Err("no value supplied for entry".to_string()),
                id: Err("no value supplied for id".to_string()),
                install_revision: Err("no value supplied for install_revision".to_string()),
                install_source: Err("no value supplied for install_source".to_string()),
                trust: Err("no value supplied for trust".to_string()),
                version: Err("no value supplied for version".to_string()),
                window_id: Ok(Default::default()),
            }
        }
    }
    impl PluginLogProvenanceV1 {
        pub fn entry<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::PluginLogProvenanceV1Entry>,
            T::Error: ::std::fmt::Display,
        {
            self.entry = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for entry: {e}"));
            self
        }
        pub fn id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::LogBoundedIdentityV1>,
            T::Error: ::std::fmt::Display,
        {
            self.id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for id: {e}"));
            self
        }
        pub fn install_revision<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::PluginLogProvenanceV1InstallRevision>,
            T::Error: ::std::fmt::Display,
        {
            self.install_revision = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for install_revision: {e}"));
            self
        }
        pub fn install_source<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::PluginLogProvenanceV1InstallSource>,
            T::Error: ::std::fmt::Display,
        {
            self.install_source = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for install_source: {e}"));
            self
        }
        pub fn trust<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::PluginLogProvenanceV1Trust>,
            T::Error: ::std::fmt::Display,
        {
            self.trust = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for trust: {e}"));
            self
        }
        pub fn version<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::PluginLogProvenanceV1Version>,
            T::Error: ::std::fmt::Display,
        {
            self.version = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for version: {e}"));
            self
        }
        pub fn window_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::LogBoundedIdentityV1>>,
            T::Error: ::std::fmt::Display,
        {
            self.window_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for window_id: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<PluginLogProvenanceV1> for super::PluginLogProvenanceV1 {
        type Error = super::error::ConversionError;
        fn try_from(
            value: PluginLogProvenanceV1,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                entry: value.entry?,
                id: value.id?,
                install_revision: value.install_revision?,
                install_source: value.install_source?,
                trust: value.trust?,
                version: value.version?,
                window_id: value.window_id?,
            })
        }
    }
    impl ::std::convert::From<super::PluginLogProvenanceV1> for PluginLogProvenanceV1 {
        fn from(value: super::PluginLogProvenanceV1) -> Self {
            Self {
                entry: Ok(value.entry),
                id: Ok(value.id),
                install_revision: Ok(value.install_revision),
                install_source: Ok(value.install_source),
                trust: Ok(value.trust),
                version: Ok(value.version),
                window_id: Ok(value.window_id),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct PublicServeRoute {
        dir: ::std::result::Result<super::PublicServeRouteDir, ::std::string::String>,
        fallback: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        headers: ::std::result::Result<
            ::std::option::Option<super::ServeHeaders>,
            ::std::string::String,
        >,
        prefix: ::std::result::Result<super::PublicServeRoutePrefix, ::std::string::String>,
        static_index_sha256: ::std::result::Result<
            ::std::option::Option<super::PublicServeRouteStaticIndexSha256>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for PublicServeRoute {
        fn default() -> Self {
            Self {
                dir: Err("no value supplied for dir".to_string()),
                fallback: Ok(Default::default()),
                headers: Ok(Default::default()),
                prefix: Err("no value supplied for prefix".to_string()),
                static_index_sha256: Ok(Default::default()),
            }
        }
    }
    impl PublicServeRoute {
        pub fn dir<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::PublicServeRouteDir>,
            T::Error: ::std::fmt::Display,
        {
            self.dir = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for dir: {e}"));
            self
        }
        pub fn fallback<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.fallback = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for fallback: {e}"));
            self
        }
        pub fn headers<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::ServeHeaders>>,
            T::Error: ::std::fmt::Display,
        {
            self.headers = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for headers: {e}"));
            self
        }
        pub fn prefix<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::PublicServeRoutePrefix>,
            T::Error: ::std::fmt::Display,
        {
            self.prefix = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for prefix: {e}"));
            self
        }
        pub fn static_index_sha256<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<
                ::std::option::Option<super::PublicServeRouteStaticIndexSha256>,
            >,
            T::Error: ::std::fmt::Display,
        {
            self.static_index_sha256 = value.try_into().map_err(|e| {
                format!("error converting supplied value for static_index_sha256: {e}")
            });
            self
        }
    }
    impl ::std::convert::TryFrom<PublicServeRoute> for super::PublicServeRoute {
        type Error = super::error::ConversionError;
        fn try_from(
            value: PublicServeRoute,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                dir: value.dir?,
                fallback: value.fallback?,
                headers: value.headers?,
                prefix: value.prefix?,
                static_index_sha256: value.static_index_sha256?,
            })
        }
    }
    impl ::std::convert::From<super::PublicServeRoute> for PublicServeRoute {
        fn from(value: super::PublicServeRoute) -> Self {
            Self {
                dir: Ok(value.dir),
                fallback: Ok(value.fallback),
                headers: Ok(value.headers),
                prefix: Ok(value.prefix),
                static_index_sha256: Ok(value.static_index_sha256),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct RpcError {
        code: ::std::result::Result<i64, ::std::string::String>,
        data: ::std::result::Result<::std::option::Option<super::ErrorData>, ::std::string::String>,
        message: ::std::result::Result<::std::string::String, ::std::string::String>,
    }
    impl ::std::default::Default for RpcError {
        fn default() -> Self {
            Self {
                code: Err("no value supplied for code".to_string()),
                data: Ok(Default::default()),
                message: Err("no value supplied for message".to_string()),
            }
        }
    }
    impl RpcError {
        pub fn code<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<i64>,
            T::Error: ::std::fmt::Display,
        {
            self.code = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for code: {e}"));
            self
        }
        pub fn data<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::ErrorData>>,
            T::Error: ::std::fmt::Display,
        {
            self.data = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for data: {e}"));
            self
        }
        pub fn message<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.message = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for message: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<RpcError> for super::RpcError {
        type Error = super::error::ConversionError;
        fn try_from(value: RpcError) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                code: value.code?,
                data: value.data?,
                message: value.message?,
            })
        }
    }
    impl ::std::convert::From<super::RpcError> for RpcError {
        fn from(value: super::RpcError) -> Self {
            Self {
                code: Ok(value.code),
                data: Ok(value.data),
                message: Ok(value.message),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct RpcFailure {
        error: ::std::result::Result<super::RpcError, ::std::string::String>,
        id: ::std::result::Result<super::RpcId, ::std::string::String>,
        jsonrpc: ::std::result::Result<::std::string::String, ::std::string::String>,
    }
    impl ::std::default::Default for RpcFailure {
        fn default() -> Self {
            Self {
                error: Err("no value supplied for error".to_string()),
                id: Err("no value supplied for id".to_string()),
                jsonrpc: Err("no value supplied for jsonrpc".to_string()),
            }
        }
    }
    impl RpcFailure {
        pub fn error<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::RpcError>,
            T::Error: ::std::fmt::Display,
        {
            self.error = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for error: {e}"));
            self
        }
        pub fn id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::RpcId>,
            T::Error: ::std::fmt::Display,
        {
            self.id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for id: {e}"));
            self
        }
        pub fn jsonrpc<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.jsonrpc = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for jsonrpc: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<RpcFailure> for super::RpcFailure {
        type Error = super::error::ConversionError;
        fn try_from(
            value: RpcFailure,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                error: value.error?,
                id: value.id?,
                jsonrpc: value.jsonrpc?,
            })
        }
    }
    impl ::std::convert::From<super::RpcFailure> for RpcFailure {
        fn from(value: super::RpcFailure) -> Self {
            Self {
                error: Ok(value.error),
                id: Ok(value.id),
                jsonrpc: Ok(value.jsonrpc),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct RpcNotification {
        jsonrpc: ::std::result::Result<::std::string::String, ::std::string::String>,
        method: ::std::result::Result<::std::string::String, ::std::string::String>,
        params: ::std::result::Result<
            ::std::option::Option<::serde_json::Value>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for RpcNotification {
        fn default() -> Self {
            Self {
                jsonrpc: Err("no value supplied for jsonrpc".to_string()),
                method: Err("no value supplied for method".to_string()),
                params: Ok(Default::default()),
            }
        }
    }
    impl RpcNotification {
        pub fn jsonrpc<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.jsonrpc = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for jsonrpc: {e}"));
            self
        }
        pub fn method<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.method = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for method: {e}"));
            self
        }
        pub fn params<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::serde_json::Value>>,
            T::Error: ::std::fmt::Display,
        {
            self.params = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for params: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<RpcNotification> for super::RpcNotification {
        type Error = super::error::ConversionError;
        fn try_from(
            value: RpcNotification,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                jsonrpc: value.jsonrpc?,
                method: value.method?,
                params: value.params?,
            })
        }
    }
    impl ::std::convert::From<super::RpcNotification> for RpcNotification {
        fn from(value: super::RpcNotification) -> Self {
            Self {
                jsonrpc: Ok(value.jsonrpc),
                method: Ok(value.method),
                params: Ok(value.params),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct RpcRequest {
        deadline_at: ::std::result::Result<::std::option::Option<u64>, ::std::string::String>,
        id: ::std::result::Result<super::RpcId, ::std::string::String>,
        jsonrpc: ::std::result::Result<::std::string::String, ::std::string::String>,
        method: ::std::result::Result<::std::string::String, ::std::string::String>,
        params: ::std::result::Result<
            ::std::option::Option<::serde_json::Value>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for RpcRequest {
        fn default() -> Self {
            Self {
                deadline_at: Ok(Default::default()),
                id: Err("no value supplied for id".to_string()),
                jsonrpc: Err("no value supplied for jsonrpc".to_string()),
                method: Err("no value supplied for method".to_string()),
                params: Ok(Default::default()),
            }
        }
    }
    impl RpcRequest {
        pub fn deadline_at<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<u64>>,
            T::Error: ::std::fmt::Display,
        {
            self.deadline_at = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for deadline_at: {e}"));
            self
        }
        pub fn id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::RpcId>,
            T::Error: ::std::fmt::Display,
        {
            self.id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for id: {e}"));
            self
        }
        pub fn jsonrpc<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.jsonrpc = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for jsonrpc: {e}"));
            self
        }
        pub fn method<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.method = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for method: {e}"));
            self
        }
        pub fn params<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::serde_json::Value>>,
            T::Error: ::std::fmt::Display,
        {
            self.params = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for params: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<RpcRequest> for super::RpcRequest {
        type Error = super::error::ConversionError;
        fn try_from(
            value: RpcRequest,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                deadline_at: value.deadline_at?,
                id: value.id?,
                jsonrpc: value.jsonrpc?,
                method: value.method?,
                params: value.params?,
            })
        }
    }
    impl ::std::convert::From<super::RpcRequest> for RpcRequest {
        fn from(value: super::RpcRequest) -> Self {
            Self {
                deadline_at: Ok(value.deadline_at),
                id: Ok(value.id),
                jsonrpc: Ok(value.jsonrpc),
                method: Ok(value.method),
                params: Ok(value.params),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct RpcSuccess {
        id: ::std::result::Result<super::RpcId, ::std::string::String>,
        jsonrpc: ::std::result::Result<::std::string::String, ::std::string::String>,
        result: ::std::result::Result<
            ::std::option::Option<::serde_json::Value>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for RpcSuccess {
        fn default() -> Self {
            Self {
                id: Err("no value supplied for id".to_string()),
                jsonrpc: Err("no value supplied for jsonrpc".to_string()),
                result: Ok(Default::default()),
            }
        }
    }
    impl RpcSuccess {
        pub fn id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::RpcId>,
            T::Error: ::std::fmt::Display,
        {
            self.id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for id: {e}"));
            self
        }
        pub fn jsonrpc<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.jsonrpc = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for jsonrpc: {e}"));
            self
        }
        pub fn result<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::serde_json::Value>>,
            T::Error: ::std::fmt::Display,
        {
            self.result = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for result: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<RpcSuccess> for super::RpcSuccess {
        type Error = super::error::ConversionError;
        fn try_from(
            value: RpcSuccess,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                id: value.id?,
                jsonrpc: value.jsonrpc?,
                result: value.result?,
            })
        }
    }
    impl ::std::convert::From<super::RpcSuccess> for RpcSuccess {
        fn from(value: super::RpcSuccess) -> Self {
            Self {
                id: Ok(value.id),
                jsonrpc: Ok(value.jsonrpc),
                result: Ok(value.result),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct ServeConfig {
        allow: ::std::result::Result<::std::vec::Vec<::std::string::String>, ::std::string::String>,
        app_api: ::std::result::Result<
            ::std::option::Option<super::ServeConfigAppApi>,
            ::std::string::String,
        >,
        headers: ::std::result::Result<
            ::std::option::Option<super::ServeHeaders>,
            ::std::string::String,
        >,
        listen_port: ::std::result::Result<
            ::std::option::Option<::std::num::NonZeroU64>,
            ::std::string::String,
        >,
        name: ::std::result::Result<::std::string::String, ::std::string::String>,
        path_secret: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        preview_dir: ::std::result::Result<
            ::std::option::Option<super::ServeConfigPreviewDir>,
            ::std::string::String,
        >,
        public_routes:
            ::std::result::Result<::std::vec::Vec<super::PublicServeRoute>, ::std::string::String>,
        routes: ::std::result::Result<::std::vec::Vec<super::ServeRoute>, ::std::string::String>,
        secret_door: ::std::result::Result<
            ::std::option::Option<super::ServeConfigSecretDoor>,
            ::std::string::String,
        >,
        serve_id: ::std::result::Result<
            ::std::option::Option<super::ServeConfigServeId>,
            ::std::string::String,
        >,
        target: ::std::result::Result<super::ServeTarget, ::std::string::String>,
        tls: ::std::result::Result<::std::option::Option<bool>, ::std::string::String>,
        vault_lease: ::std::result::Result<
            ::std::option::Option<super::ServeConfigVaultLease>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for ServeConfig {
        fn default() -> Self {
            Self {
                allow: Ok(Default::default()),
                app_api: Ok(Default::default()),
                headers: Ok(Default::default()),
                listen_port: Ok(Default::default()),
                name: Err("no value supplied for name".to_string()),
                path_secret: Ok(Default::default()),
                preview_dir: Ok(Default::default()),
                public_routes: Ok(Default::default()),
                routes: Ok(Default::default()),
                secret_door: Ok(Default::default()),
                serve_id: Ok(Default::default()),
                target: Err("no value supplied for target".to_string()),
                tls: Ok(Default::default()),
                vault_lease: Ok(Default::default()),
            }
        }
    }
    impl ServeConfig {
        pub fn allow<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.allow = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for allow: {e}"));
            self
        }
        pub fn app_api<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::ServeConfigAppApi>>,
            T::Error: ::std::fmt::Display,
        {
            self.app_api = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for app_api: {e}"));
            self
        }
        pub fn headers<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::ServeHeaders>>,
            T::Error: ::std::fmt::Display,
        {
            self.headers = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for headers: {e}"));
            self
        }
        pub fn listen_port<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::num::NonZeroU64>>,
            T::Error: ::std::fmt::Display,
        {
            self.listen_port = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for listen_port: {e}"));
            self
        }
        pub fn name<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.name = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for name: {e}"));
            self
        }
        pub fn path_secret<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.path_secret = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for path_secret: {e}"));
            self
        }
        pub fn preview_dir<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::ServeConfigPreviewDir>>,
            T::Error: ::std::fmt::Display,
        {
            self.preview_dir = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for preview_dir: {e}"));
            self
        }
        pub fn public_routes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::PublicServeRoute>>,
            T::Error: ::std::fmt::Display,
        {
            self.public_routes = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for public_routes: {e}"));
            self
        }
        pub fn routes<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::ServeRoute>>,
            T::Error: ::std::fmt::Display,
        {
            self.routes = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for routes: {e}"));
            self
        }
        pub fn secret_door<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::ServeConfigSecretDoor>>,
            T::Error: ::std::fmt::Display,
        {
            self.secret_door = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for secret_door: {e}"));
            self
        }
        pub fn serve_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::ServeConfigServeId>>,
            T::Error: ::std::fmt::Display,
        {
            self.serve_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for serve_id: {e}"));
            self
        }
        pub fn target<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::ServeTarget>,
            T::Error: ::std::fmt::Display,
        {
            self.target = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for target: {e}"));
            self
        }
        pub fn tls<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<bool>>,
            T::Error: ::std::fmt::Display,
        {
            self.tls = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for tls: {e}"));
            self
        }
        pub fn vault_lease<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::ServeConfigVaultLease>>,
            T::Error: ::std::fmt::Display,
        {
            self.vault_lease = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for vault_lease: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<ServeConfig> for super::ServeConfig {
        type Error = super::error::ConversionError;
        fn try_from(
            value: ServeConfig,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                allow: value.allow?,
                app_api: value.app_api?,
                headers: value.headers?,
                listen_port: value.listen_port?,
                name: value.name?,
                path_secret: value.path_secret?,
                preview_dir: value.preview_dir?,
                public_routes: value.public_routes?,
                routes: value.routes?,
                secret_door: value.secret_door?,
                serve_id: value.serve_id?,
                target: value.target?,
                tls: value.tls?,
                vault_lease: value.vault_lease?,
            })
        }
    }
    impl ::std::convert::From<super::ServeConfig> for ServeConfig {
        fn from(value: super::ServeConfig) -> Self {
            Self {
                allow: Ok(value.allow),
                app_api: Ok(value.app_api),
                headers: Ok(value.headers),
                listen_port: Ok(value.listen_port),
                name: Ok(value.name),
                path_secret: Ok(value.path_secret),
                preview_dir: Ok(value.preview_dir),
                public_routes: Ok(value.public_routes),
                routes: Ok(value.routes),
                secret_door: Ok(value.secret_door),
                serve_id: Ok(value.serve_id),
                target: Ok(value.target),
                tls: Ok(value.tls),
                vault_lease: Ok(value.vault_lease),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct ServeConfigAppApi {
        path_secret:
            ::std::result::Result<super::ServeConfigAppApiPathSecret, ::std::string::String>,
        target_port: ::std::result::Result<::std::num::NonZeroU64, ::std::string::String>,
    }
    impl ::std::default::Default for ServeConfigAppApi {
        fn default() -> Self {
            Self {
                path_secret: Err("no value supplied for path_secret".to_string()),
                target_port: Err("no value supplied for target_port".to_string()),
            }
        }
    }
    impl ServeConfigAppApi {
        pub fn path_secret<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::ServeConfigAppApiPathSecret>,
            T::Error: ::std::fmt::Display,
        {
            self.path_secret = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for path_secret: {e}"));
            self
        }
        pub fn target_port<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::num::NonZeroU64>,
            T::Error: ::std::fmt::Display,
        {
            self.target_port = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for target_port: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<ServeConfigAppApi> for super::ServeConfigAppApi {
        type Error = super::error::ConversionError;
        fn try_from(
            value: ServeConfigAppApi,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                path_secret: value.path_secret?,
                target_port: value.target_port?,
            })
        }
    }
    impl ::std::convert::From<super::ServeConfigAppApi> for ServeConfigAppApi {
        fn from(value: super::ServeConfigAppApi) -> Self {
            Self {
                path_secret: Ok(value.path_secret),
                target_port: Ok(value.target_port),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct ServeEntry {
        allow: ::std::result::Result<::std::vec::Vec<::std::string::String>, ::std::string::String>,
        error: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        listen_port: ::std::result::Result<::std::num::NonZeroU64, ::std::string::String>,
        name: ::std::result::Result<::std::string::String, ::std::string::String>,
        serve_id: ::std::result::Result<super::ServeEntryServeId, ::std::string::String>,
        status: ::std::result::Result<
            ::std::option::Option<super::ServeEntryStatus>,
            ::std::string::String,
        >,
        target: ::std::result::Result<super::ServeTarget, ::std::string::String>,
        tls: ::std::result::Result<::std::option::Option<bool>, ::std::string::String>,
        url: ::std::result::Result<::std::string::String, ::std::string::String>,
    }
    impl ::std::default::Default for ServeEntry {
        fn default() -> Self {
            Self {
                allow: Ok(Default::default()),
                error: Ok(Default::default()),
                listen_port: Err("no value supplied for listen_port".to_string()),
                name: Err("no value supplied for name".to_string()),
                serve_id: Err("no value supplied for serve_id".to_string()),
                status: Ok(Default::default()),
                target: Err("no value supplied for target".to_string()),
                tls: Ok(Default::default()),
                url: Err("no value supplied for url".to_string()),
            }
        }
    }
    impl ServeEntry {
        pub fn allow<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.allow = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for allow: {e}"));
            self
        }
        pub fn error<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.error = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for error: {e}"));
            self
        }
        pub fn listen_port<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::num::NonZeroU64>,
            T::Error: ::std::fmt::Display,
        {
            self.listen_port = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for listen_port: {e}"));
            self
        }
        pub fn name<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.name = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for name: {e}"));
            self
        }
        pub fn serve_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::ServeEntryServeId>,
            T::Error: ::std::fmt::Display,
        {
            self.serve_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for serve_id: {e}"));
            self
        }
        pub fn status<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::ServeEntryStatus>>,
            T::Error: ::std::fmt::Display,
        {
            self.status = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for status: {e}"));
            self
        }
        pub fn target<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::ServeTarget>,
            T::Error: ::std::fmt::Display,
        {
            self.target = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for target: {e}"));
            self
        }
        pub fn tls<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<bool>>,
            T::Error: ::std::fmt::Display,
        {
            self.tls = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for tls: {e}"));
            self
        }
        pub fn url<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.url = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for url: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<ServeEntry> for super::ServeEntry {
        type Error = super::error::ConversionError;
        fn try_from(
            value: ServeEntry,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                allow: value.allow?,
                error: value.error?,
                listen_port: value.listen_port?,
                name: value.name?,
                serve_id: value.serve_id?,
                status: value.status?,
                target: value.target?,
                tls: value.tls?,
                url: value.url?,
            })
        }
    }
    impl ::std::convert::From<super::ServeEntry> for ServeEntry {
        fn from(value: super::ServeEntry) -> Self {
            Self {
                allow: Ok(value.allow),
                error: Ok(value.error),
                listen_port: Ok(value.listen_port),
                name: Ok(value.name),
                serve_id: Ok(value.serve_id),
                status: Ok(value.status),
                target: Ok(value.target),
                tls: Ok(value.tls),
                url: Ok(value.url),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct ServeHeader {
        name: ::std::result::Result<super::ServeHeaderName, ::std::string::String>,
        value: ::std::result::Result<super::ServeHeaderValue, ::std::string::String>,
    }
    impl ::std::default::Default for ServeHeader {
        fn default() -> Self {
            Self {
                name: Err("no value supplied for name".to_string()),
                value: Err("no value supplied for value".to_string()),
            }
        }
    }
    impl ServeHeader {
        pub fn name<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::ServeHeaderName>,
            T::Error: ::std::fmt::Display,
        {
            self.name = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for name: {e}"));
            self
        }
        pub fn value<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::ServeHeaderValue>,
            T::Error: ::std::fmt::Display,
        {
            self.value = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for value: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<ServeHeader> for super::ServeHeader {
        type Error = super::error::ConversionError;
        fn try_from(
            value: ServeHeader,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                name: value.name?,
                value: value.value?,
            })
        }
    }
    impl ::std::convert::From<super::ServeHeader> for ServeHeader {
        fn from(value: super::ServeHeader) -> Self {
            Self {
                name: Ok(value.name),
                value: Ok(value.value),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct ServeRoute {
        prefix: ::std::result::Result<super::ServeRoutePrefix, ::std::string::String>,
        target_port: ::std::result::Result<::std::num::NonZeroU64, ::std::string::String>,
    }
    impl ::std::default::Default for ServeRoute {
        fn default() -> Self {
            Self {
                prefix: Err("no value supplied for prefix".to_string()),
                target_port: Err("no value supplied for target_port".to_string()),
            }
        }
    }
    impl ServeRoute {
        pub fn prefix<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::ServeRoutePrefix>,
            T::Error: ::std::fmt::Display,
        {
            self.prefix = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for prefix: {e}"));
            self
        }
        pub fn target_port<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::num::NonZeroU64>,
            T::Error: ::std::fmt::Display,
        {
            self.target_port = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for target_port: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<ServeRoute> for super::ServeRoute {
        type Error = super::error::ConversionError;
        fn try_from(
            value: ServeRoute,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                prefix: value.prefix?,
                target_port: value.target_port?,
            })
        }
    }
    impl ::std::convert::From<super::ServeRoute> for ServeRoute {
        fn from(value: super::ServeRoute) -> Self {
            Self {
                prefix: Ok(value.prefix),
                target_port: Ok(value.target_port),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct StoreSnapshot {
        slices: ::std::result::Result<
            ::serde_json::Map<::std::string::String, ::serde_json::Value>,
            ::std::string::String,
        >,
        store_id: ::std::result::Result<::std::string::String, ::std::string::String>,
    }
    impl ::std::default::Default for StoreSnapshot {
        fn default() -> Self {
            Self {
                slices: Err("no value supplied for slices".to_string()),
                store_id: Err("no value supplied for store_id".to_string()),
            }
        }
    }
    impl StoreSnapshot {
        pub fn slices<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<
                ::serde_json::Map<::std::string::String, ::serde_json::Value>,
            >,
            T::Error: ::std::fmt::Display,
        {
            self.slices = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for slices: {e}"));
            self
        }
        pub fn store_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.store_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for store_id: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<StoreSnapshot> for super::StoreSnapshot {
        type Error = super::error::ConversionError;
        fn try_from(
            value: StoreSnapshot,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                slices: value.slices?,
                store_id: value.store_id?,
            })
        }
    }
    impl ::std::convert::From<super::StoreSnapshot> for StoreSnapshot {
        fn from(value: super::StoreSnapshot) -> Self {
            Self {
                slices: Ok(value.slices),
                store_id: Ok(value.store_id),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct TerminalEndpoints {
        auth_token: ::std::result::Result<::std::string::String, ::std::string::String>,
        control_socket: ::std::result::Result<::std::string::String, ::std::string::String>,
        frame_socket: ::std::result::Result<::std::string::String, ::std::string::String>,
    }
    impl ::std::default::Default for TerminalEndpoints {
        fn default() -> Self {
            Self {
                auth_token: Err("no value supplied for auth_token".to_string()),
                control_socket: Err("no value supplied for control_socket".to_string()),
                frame_socket: Err("no value supplied for frame_socket".to_string()),
            }
        }
    }
    impl TerminalEndpoints {
        pub fn auth_token<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.auth_token = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for auth_token: {e}"));
            self
        }
        pub fn control_socket<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.control_socket = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for control_socket: {e}"));
            self
        }
        pub fn frame_socket<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.frame_socket = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for frame_socket: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<TerminalEndpoints> for super::TerminalEndpoints {
        type Error = super::error::ConversionError;
        fn try_from(
            value: TerminalEndpoints,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                auth_token: value.auth_token?,
                control_socket: value.control_socket?,
                frame_socket: value.frame_socket?,
            })
        }
    }
    impl ::std::convert::From<super::TerminalEndpoints> for TerminalEndpoints {
        fn from(value: super::TerminalEndpoints) -> Self {
            Self {
                auth_token: Ok(value.auth_token),
                control_socket: Ok(value.control_socket),
                frame_socket: Ok(value.frame_socket),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct TerminalRouteCell {
        cell_boot_id: ::std::result::Result<::std::string::String, ::std::string::String>,
        cell_instance_id: ::std::result::Result<i64, ::std::string::String>,
        doors: ::std::result::Result<
            ::std::option::Option<super::CellEndpointSet>,
            ::std::string::String,
        >,
        endpoints: ::std::result::Result<super::TerminalEndpoints, ::std::string::String>,
        grant_key: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        grant_key_generation:
            ::std::result::Result<::std::option::Option<i64>, ::std::string::String>,
        pid: ::std::result::Result<i64, ::std::string::String>,
        role: ::std::result::Result<
            ::std::option::Option<super::TerminalCellRole>,
            ::std::string::String,
        >,
        token_generation: ::std::result::Result<i64, ::std::string::String>,
        workload_class: ::std::result::Result<
            ::std::option::Option<super::TerminalWorkloadClass>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for TerminalRouteCell {
        fn default() -> Self {
            Self {
                cell_boot_id: Err("no value supplied for cell_boot_id".to_string()),
                cell_instance_id: Err("no value supplied for cell_instance_id".to_string()),
                doors: Ok(Default::default()),
                endpoints: Err("no value supplied for endpoints".to_string()),
                grant_key: Ok(Default::default()),
                grant_key_generation: Ok(Default::default()),
                pid: Err("no value supplied for pid".to_string()),
                role: Ok(Default::default()),
                token_generation: Err("no value supplied for token_generation".to_string()),
                workload_class: Ok(Default::default()),
            }
        }
    }
    impl TerminalRouteCell {
        pub fn cell_boot_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.cell_boot_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for cell_boot_id: {e}"));
            self
        }
        pub fn cell_instance_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<i64>,
            T::Error: ::std::fmt::Display,
        {
            self.cell_instance_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for cell_instance_id: {e}"));
            self
        }
        pub fn doors<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::CellEndpointSet>>,
            T::Error: ::std::fmt::Display,
        {
            self.doors = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for doors: {e}"));
            self
        }
        pub fn endpoints<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::TerminalEndpoints>,
            T::Error: ::std::fmt::Display,
        {
            self.endpoints = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for endpoints: {e}"));
            self
        }
        pub fn grant_key<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.grant_key = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for grant_key: {e}"));
            self
        }
        pub fn grant_key_generation<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<i64>>,
            T::Error: ::std::fmt::Display,
        {
            self.grant_key_generation = value.try_into().map_err(|e| {
                format!("error converting supplied value for grant_key_generation: {e}")
            });
            self
        }
        pub fn pid<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<i64>,
            T::Error: ::std::fmt::Display,
        {
            self.pid = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for pid: {e}"));
            self
        }
        pub fn role<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::TerminalCellRole>>,
            T::Error: ::std::fmt::Display,
        {
            self.role = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for role: {e}"));
            self
        }
        pub fn token_generation<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<i64>,
            T::Error: ::std::fmt::Display,
        {
            self.token_generation = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for token_generation: {e}"));
            self
        }
        pub fn workload_class<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::TerminalWorkloadClass>>,
            T::Error: ::std::fmt::Display,
        {
            self.workload_class = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for workload_class: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<TerminalRouteCell> for super::TerminalRouteCell {
        type Error = super::error::ConversionError;
        fn try_from(
            value: TerminalRouteCell,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                cell_boot_id: value.cell_boot_id?,
                cell_instance_id: value.cell_instance_id?,
                doors: value.doors?,
                endpoints: value.endpoints?,
                grant_key: value.grant_key?,
                grant_key_generation: value.grant_key_generation?,
                pid: value.pid?,
                role: value.role?,
                token_generation: value.token_generation?,
                workload_class: value.workload_class?,
            })
        }
    }
    impl ::std::convert::From<super::TerminalRouteCell> for TerminalRouteCell {
        fn from(value: super::TerminalRouteCell) -> Self {
            Self {
                cell_boot_id: Ok(value.cell_boot_id),
                cell_instance_id: Ok(value.cell_instance_id),
                doors: Ok(value.doors),
                endpoints: Ok(value.endpoints),
                grant_key: Ok(value.grant_key),
                grant_key_generation: Ok(value.grant_key_generation),
                pid: Ok(value.pid),
                role: Ok(value.role),
                token_generation: Ok(value.token_generation),
                workload_class: Ok(value.workload_class),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct TerminalRouteSnapshot {
        cells:
            ::std::result::Result<::std::vec::Vec<super::TerminalRouteCell>, ::std::string::String>,
        revision: ::std::result::Result<i64, ::std::string::String>,
    }
    impl ::std::default::Default for TerminalRouteSnapshot {
        fn default() -> Self {
            Self {
                cells: Err("no value supplied for cells".to_string()),
                revision: Err("no value supplied for revision".to_string()),
            }
        }
    }
    impl TerminalRouteSnapshot {
        pub fn cells<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::TerminalRouteCell>>,
            T::Error: ::std::fmt::Display,
        {
            self.cells = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for cells: {e}"));
            self
        }
        pub fn revision<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<i64>,
            T::Error: ::std::fmt::Display,
        {
            self.revision = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for revision: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<TerminalRouteSnapshot> for super::TerminalRouteSnapshot {
        type Error = super::error::ConversionError;
        fn try_from(
            value: TerminalRouteSnapshot,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                cells: value.cells?,
                revision: value.revision?,
            })
        }
    }
    impl ::std::convert::From<super::TerminalRouteSnapshot> for TerminalRouteSnapshot {
        fn from(value: super::TerminalRouteSnapshot) -> Self {
            Self {
                cells: Ok(value.cells),
                revision: Ok(value.revision),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct TerminalRoutesStreamPayload {
        cells:
            ::std::result::Result<::std::vec::Vec<super::TerminalRouteCell>, ::std::string::String>,
        revision: ::std::result::Result<i64, ::std::string::String>,
        terminal_mesh: ::std::result::Result<::std::option::Option<bool>, ::std::string::String>,
    }
    impl ::std::default::Default for TerminalRoutesStreamPayload {
        fn default() -> Self {
            Self {
                cells: Err("no value supplied for cells".to_string()),
                revision: Err("no value supplied for revision".to_string()),
                terminal_mesh: Ok(Default::default()),
            }
        }
    }
    impl TerminalRoutesStreamPayload {
        pub fn cells<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::vec::Vec<super::TerminalRouteCell>>,
            T::Error: ::std::fmt::Display,
        {
            self.cells = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for cells: {e}"));
            self
        }
        pub fn revision<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<i64>,
            T::Error: ::std::fmt::Display,
        {
            self.revision = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for revision: {e}"));
            self
        }
        pub fn terminal_mesh<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<bool>>,
            T::Error: ::std::fmt::Display,
        {
            self.terminal_mesh = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for terminal_mesh: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<TerminalRoutesStreamPayload> for super::TerminalRoutesStreamPayload {
        type Error = super::error::ConversionError;
        fn try_from(
            value: TerminalRoutesStreamPayload,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                cells: value.cells?,
                revision: value.revision?,
                terminal_mesh: value.terminal_mesh?,
            })
        }
    }
    impl ::std::convert::From<super::TerminalRoutesStreamPayload> for TerminalRoutesStreamPayload {
        fn from(value: super::TerminalRoutesStreamPayload) -> Self {
            Self {
                cells: Ok(value.cells),
                revision: Ok(value.revision),
                terminal_mesh: Ok(value.terminal_mesh),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct TerminalStartedFor {
        process: ::std::result::Result<
            ::std::option::Option<super::TerminalStartedForProcess>,
            ::std::string::String,
        >,
        root: ::std::result::Result<
            ::std::option::Option<super::TerminalStartedForId>,
            ::std::string::String,
        >,
        run: ::std::result::Result<super::TerminalStartedForId, ::std::string::String>,
        spark: ::std::result::Result<
            ::std::option::Option<super::TerminalStartedForId>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for TerminalStartedFor {
        fn default() -> Self {
            Self {
                process: Ok(Default::default()),
                root: Ok(Default::default()),
                run: Err("no value supplied for run".to_string()),
                spark: Ok(Default::default()),
            }
        }
    }
    impl TerminalStartedFor {
        pub fn process<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::TerminalStartedForProcess>>,
            T::Error: ::std::fmt::Display,
        {
            self.process = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for process: {e}"));
            self
        }
        pub fn root<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::TerminalStartedForId>>,
            T::Error: ::std::fmt::Display,
        {
            self.root = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for root: {e}"));
            self
        }
        pub fn run<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::TerminalStartedForId>,
            T::Error: ::std::fmt::Display,
        {
            self.run = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for run: {e}"));
            self
        }
        pub fn spark<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::TerminalStartedForId>>,
            T::Error: ::std::fmt::Display,
        {
            self.spark = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for spark: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<TerminalStartedFor> for super::TerminalStartedFor {
        type Error = super::error::ConversionError;
        fn try_from(
            value: TerminalStartedFor,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                process: value.process?,
                root: value.root?,
                run: value.run?,
                spark: value.spark?,
            })
        }
    }
    impl ::std::convert::From<super::TerminalStartedFor> for TerminalStartedFor {
        fn from(value: super::TerminalStartedFor) -> Self {
            Self {
                process: Ok(value.process),
                root: Ok(value.root),
                run: Ok(value.run),
                spark: Ok(value.spark),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct TerminalStartedForEntry {
        process: ::std::result::Result<
            ::std::option::Option<super::TerminalStartedForProcess>,
            ::std::string::String,
        >,
        root: ::std::result::Result<
            ::std::option::Option<super::TerminalStartedForId>,
            ::std::string::String,
        >,
        run: ::std::result::Result<super::TerminalStartedForId, ::std::string::String>,
        session_id: ::std::result::Result<super::TerminalStartedForId, ::std::string::String>,
        spark: ::std::result::Result<
            ::std::option::Option<super::TerminalStartedForId>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for TerminalStartedForEntry {
        fn default() -> Self {
            Self {
                process: Ok(Default::default()),
                root: Ok(Default::default()),
                run: Err("no value supplied for run".to_string()),
                session_id: Err("no value supplied for session_id".to_string()),
                spark: Ok(Default::default()),
            }
        }
    }
    impl TerminalStartedForEntry {
        pub fn process<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::TerminalStartedForProcess>>,
            T::Error: ::std::fmt::Display,
        {
            self.process = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for process: {e}"));
            self
        }
        pub fn root<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::TerminalStartedForId>>,
            T::Error: ::std::fmt::Display,
        {
            self.root = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for root: {e}"));
            self
        }
        pub fn run<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::TerminalStartedForId>,
            T::Error: ::std::fmt::Display,
        {
            self.run = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for run: {e}"));
            self
        }
        pub fn session_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::TerminalStartedForId>,
            T::Error: ::std::fmt::Display,
        {
            self.session_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for session_id: {e}"));
            self
        }
        pub fn spark<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<super::TerminalStartedForId>>,
            T::Error: ::std::fmt::Display,
        {
            self.spark = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for spark: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<TerminalStartedForEntry> for super::TerminalStartedForEntry {
        type Error = super::error::ConversionError;
        fn try_from(
            value: TerminalStartedForEntry,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                process: value.process?,
                root: value.root?,
                run: value.run?,
                session_id: value.session_id?,
                spark: value.spark?,
            })
        }
    }
    impl ::std::convert::From<super::TerminalStartedForEntry> for TerminalStartedForEntry {
        fn from(value: super::TerminalStartedForEntry) -> Self {
            Self {
                process: Ok(value.process),
                root: Ok(value.root),
                run: Ok(value.run),
                session_id: Ok(value.session_id),
                spark: Ok(value.spark),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct TerminalStartedForProcess {
        pid: ::std::result::Result<i64, ::std::string::String>,
        started_at_ms: ::std::result::Result<u64, ::std::string::String>,
    }
    impl ::std::default::Default for TerminalStartedForProcess {
        fn default() -> Self {
            Self {
                pid: Err("no value supplied for pid".to_string()),
                started_at_ms: Err("no value supplied for started_at_ms".to_string()),
            }
        }
    }
    impl TerminalStartedForProcess {
        pub fn pid<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<i64>,
            T::Error: ::std::fmt::Display,
        {
            self.pid = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for pid: {e}"));
            self
        }
        pub fn started_at_ms<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<u64>,
            T::Error: ::std::fmt::Display,
        {
            self.started_at_ms = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for started_at_ms: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<TerminalStartedForProcess> for super::TerminalStartedForProcess {
        type Error = super::error::ConversionError;
        fn try_from(
            value: TerminalStartedForProcess,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                pid: value.pid?,
                started_at_ms: value.started_at_ms?,
            })
        }
    }
    impl ::std::convert::From<super::TerminalStartedForProcess> for TerminalStartedForProcess {
        fn from(value: super::TerminalStartedForProcess) -> Self {
            Self {
                pid: Ok(value.pid),
                started_at_ms: Ok(value.started_at_ms),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct UnavailableDetails {
        device: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        progress: ::std::result::Result<::std::option::Option<f64>, ::std::string::String>,
        service: ::std::result::Result<::std::string::String, ::std::string::String>,
        state: ::std::result::Result<::std::string::String, ::std::string::String>,
    }
    impl ::std::default::Default for UnavailableDetails {
        fn default() -> Self {
            Self {
                device: Ok(Default::default()),
                progress: Ok(Default::default()),
                service: Err("no value supplied for service".to_string()),
                state: Err("no value supplied for state".to_string()),
            }
        }
    }
    impl UnavailableDetails {
        pub fn device<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.device = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for device: {e}"));
            self
        }
        pub fn progress<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<f64>>,
            T::Error: ::std::fmt::Display,
        {
            self.progress = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for progress: {e}"));
            self
        }
        pub fn service<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.service = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for service: {e}"));
            self
        }
        pub fn state<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.state = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for state: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<UnavailableDetails> for super::UnavailableDetails {
        type Error = super::error::ConversionError;
        fn try_from(
            value: UnavailableDetails,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                device: value.device?,
                progress: value.progress?,
                service: value.service?,
                state: value.state?,
            })
        }
    }
    impl ::std::convert::From<super::UnavailableDetails> for UnavailableDetails {
        fn from(value: super::UnavailableDetails) -> Self {
            Self {
                device: Ok(value.device),
                progress: Ok(value.progress),
                service: Ok(value.service),
                state: Ok(value.state),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct UnitHealth {
        auth_url: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        detail: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        state: ::std::result::Result<super::UnitState, ::std::string::String>,
        unit: ::std::result::Result<::std::string::String, ::std::string::String>,
    }
    impl ::std::default::Default for UnitHealth {
        fn default() -> Self {
            Self {
                auth_url: Ok(Default::default()),
                detail: Ok(Default::default()),
                state: Err("no value supplied for state".to_string()),
                unit: Err("no value supplied for unit".to_string()),
            }
        }
    }
    impl UnitHealth {
        pub fn auth_url<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.auth_url = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for auth_url: {e}"));
            self
        }
        pub fn detail<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.detail = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for detail: {e}"));
            self
        }
        pub fn state<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<super::UnitState>,
            T::Error: ::std::fmt::Display,
        {
            self.state = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for state: {e}"));
            self
        }
        pub fn unit<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.unit = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for unit: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<UnitHealth> for super::UnitHealth {
        type Error = super::error::ConversionError;
        fn try_from(
            value: UnitHealth,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                auth_url: value.auth_url?,
                detail: value.detail?,
                state: value.state?,
                unit: value.unit?,
            })
        }
    }
    impl ::std::convert::From<super::UnitHealth> for UnitHealth {
        fn from(value: super::UnitHealth) -> Self {
            Self {
                auth_url: Ok(value.auth_url),
                detail: Ok(value.detail),
                state: Ok(value.state),
                unit: Ok(value.unit),
            }
        }
    }
    #[derive(Clone, Debug)]
    pub struct WhoIsIdentity {
        device_name: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
        login: ::std::result::Result<::std::string::String, ::std::string::String>,
        tailscale_id: ::std::result::Result<
            ::std::option::Option<::std::string::String>,
            ::std::string::String,
        >,
    }
    impl ::std::default::Default for WhoIsIdentity {
        fn default() -> Self {
            Self {
                device_name: Ok(Default::default()),
                login: Err("no value supplied for login".to_string()),
                tailscale_id: Ok(Default::default()),
            }
        }
    }
    impl WhoIsIdentity {
        pub fn device_name<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.device_name = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for device_name: {e}"));
            self
        }
        pub fn login<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::string::String>,
            T::Error: ::std::fmt::Display,
        {
            self.login = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for login: {e}"));
            self
        }
        pub fn tailscale_id<T>(mut self, value: T) -> Self
        where
            T: ::std::convert::TryInto<::std::option::Option<::std::string::String>>,
            T::Error: ::std::fmt::Display,
        {
            self.tailscale_id = value
                .try_into()
                .map_err(|e| format!("error converting supplied value for tailscale_id: {e}"));
            self
        }
    }
    impl ::std::convert::TryFrom<WhoIsIdentity> for super::WhoIsIdentity {
        type Error = super::error::ConversionError;
        fn try_from(
            value: WhoIsIdentity,
        ) -> ::std::result::Result<Self, super::error::ConversionError> {
            Ok(Self {
                device_name: value.device_name?,
                login: value.login?,
                tailscale_id: value.tailscale_id?,
            })
        }
    }
    impl ::std::convert::From<super::WhoIsIdentity> for WhoIsIdentity {
        fn from(value: super::WhoIsIdentity) -> Self {
            Self {
                device_name: Ok(value.device_name),
                login: Ok(value.login),
                tailscale_id: Ok(value.tailscale_id),
            }
        }
    }
}
